# Arxitektura Auditi (ARCHITECTURE_AUDIT)

**Baho:** **5 / 10**

---

## 1. Loyiha Inventarizatsiyasi (Module Inventory)

### To‘liq ishlaydigan modullar
- `backend/cmd/server/main.go` — Server yuklanishi va `SIGINT`/`SIGTERM` graceful shutdown.
- `backend/internal/engine/{types,uci,pool}.go` — Stockfish 19 UCI jarayon boshqaruvi, `info`/`wdl`/`pv`/`bestmove` tahlili va kontekst bekor qilish.
- `backend/internal/analysis/{service,cache,classifier,review}.go` — Oqimli pozitsiya tahlili, LRU+TTL kesh, in-flight deduplication, PGN to‘liq partiya tahlili.
- `backend/internal/api/{server,importer,ratelimit}.go` — 6 ta REST endpoint, `/ws/analyze`, Lichess/Chess.com public import.
- `web/src/{app,components,hooks,lib}/*` — Interaktiv SVG doska, EvalBar, streaming MultiPV, EvalGraph, Import modal, Telemetry drawer.

### Qisman ishlaydigan yoki hujjat bilan zid qismlar
- **Syzygy Tablebase (`docs/ARCHITECTURE.md:10,14` vs kod):** Hujjatda *"instant Syzygy short-circuit"* va *"LRU cache"* yozilgan, lekin amalda `service.go:137-182` Stockfishni baribir ishga tushiradi va `syzygy.go:187-199` oddiy FIFO kesh ishlatadi.
- **WebSocket xavfsizligi (`docs/ARCHITECTURE.md:50` vs `server.go:211-213`):** Hujjatda *"WebSocket origin checks"* yozilgan, amalda `InsecureSkipVerify: true` yoqilgan.
- **Yagona yurish klassifikatsiyasi:** `analysis.Service` va `api.Server` o‘rtasida bo‘linib ketgan (split-brain), natijada WS orqali 2x–3x takroriy hisoblash yuz beradi.
- **PWA offline rejimi (`web/public/sw.js`):** Statik qobiq keshlanadi, lekin klient-tomon Stockfish WASM yo‘q — offline holatda tahlil ishlamaydi.

### Umuman mavjud bo‘lmagan (Production uchun zarur) qismlar
- Ma’lumotlar bazasi (PostgreSQL/Redis) va persistensiya.
- Autentifikatsiya, foydalanuvchi hisoblari, rollar, kvotalar, billing.
- Multi-engine registry (`engineId` tanlash, Stockfish vs Lc0 vs Obsidian).
- Variation daraxti, PGN izohlar/NAGlar, bulutli studiyalar (Studies).
- Docker, CI/CD, Prometheus/OpenTelemetry, strukturali JSON logging.

---

## 2. SOLID va Clean Architecture Tahlili

| Tamoyil | Holat | Konkret dalillar |
|---|---|---|
| **SRP** | Buzilgan | `service.go` (517 qator) 8 ta mas’uliyatni jamlagan; `api/server.go:322-357` biznes logikasini (FEN/taktika/klassifikatsiya) transport qatlamiga olib chiqqan; `classifier.go` (505 qator) matematik modelni UZ/EN matnlar bilan aralashtirgan; `page.tsx` (462 qator) 14 ta `useState`li God komponent. |
| **OCP** | Buzilgan | 3-til (masalan, rus tili) qo‘shish uchun backendda 5+ struct va frontendda inline `lang === "uz"` shartlarini tahrirlash kerak; yangi dvigatel qo‘shish `uci.go:115` (`UCI_ShowWDL`ni handshake tekshirmasdan yuborish), `config.go:15` va `cache.go:42`ni o‘zgartirishni talab qiladi. |
| **DIP** | Qisman buzilgan | `analysis.Service` konkret `*Cache`, `*tablebase.Client`, `*metrics.Collector`ga bog‘langan (faqat `engine.Provider` interfeys). `engine.Pool` konkret `*UCIWorker`ga qattiq bog‘langan. |
| **ISP** | Qisman buzilgan | `engine.Provider` (`engine/types.go:73-78`) qidiruv va pool telemetriyasini bitta interfeysga birlashtirgan. |

---

## 3. Strategik Savollarga Aniq Javoblar

1. **Yangi chess engine qo‘shish qanchalik oson?**
   - **Obsidian / Berserk (CPU Alpha-Beta):** O‘rtacha murakkablik — Engine Registry, `engineId` parametri, kesh kalitiga `engineId` qo‘shish va UCI `option name` qobiliyatlarini handshake paytida o‘qish talab qilinadi.
   - **Leela Chess Zero (GPU MCTS):** Katta refaktoring kerak — `buildGoCommand` (`uci.go:303`) `go nodes N` ni qo‘llab-quvvatlamaydi, `cache.go:63` esa faqat `Depth` bo‘yicha tekshiradi (MCTS’da depth ma’nosiz), `WorkerConfig` GPU backend/weights parametrlarini qabul qilmaydi.
2. **Engine almashtirilganda UI yoki biznes logikasini qayta yozish kerakmi?**
   - UI’da minimal o‘zgarish kerak (faqat `EngineLinesPanel` va `TelemetryDrawer`dagi `"Stockfish 19"` fallback matni va engine tanlagich). Biznes logikasida esa `cache.go` va `service.go`ga `engineId` + `nodes`-based kesh qo‘shish talab etiladi.
3. **Yangi developer loyihani tez tushuna oladimi?**
   - Paketlar ajratilishi yaxshi va kod ixcham, ammo 0-izoh qoidasi bilan birga `service.go` (517L), `classifier.go` (505L) va `page.tsx` (462L) kabi katta fayllar hamda `docs/`dagi 3 ta eskirgan da’vo onboardingni sekinlashtiradi.
4. **Mobil, desktop va web platformalariga kengaytirish mumkinmi?**
   - **Web:** Ha, asos tayyor.
   - **Mobil:** Hozircha cheklangan — 120s sinxron `POST /api/v1/review` mobil tarmoqlarda uziladi (async job + SSE/WS progress kerak), touch drag-and-drop yo‘q, OpenAPI spetsifikatsiyasi yo‘q.
   - **Desktop (Tauri/Electron):** `config.go:66-81` faqat Windows `.exe` izlaydi, OS process-group/Job-Object yo‘qligi sabab ota jarayon qulasa yetim `stockfish.exe` qoladi; shuningdek GPLv3 tarqatish majburiyatlari yuzaga keladi.
5. **Foydalanuvchilar soni 100 barobar oshsa, birinchi bo‘lib qaysi komponent cheklovga aylanadi?**
   - **1-navbatda (2–5 foydalanuvchida):** `ReviewGame` (`review.go:116`) barcha `poolSize` workerlarni band qilib, jonli WS foydalanuvchilarini to‘liq och qoldiradi (Head-of-Line Pool Starvation).
   - **2-navbatda (10–20 foydalanuvchida):** Har bir yurishda 2x–3x `attachMoveClassification` + `MultiPV` 3↔2 almashinuvi (`setoption` + `isready` pauzalari).
   - **3-navbatda (gorizontal masshtablashda):** Process-local `Cache`, `inflight`, `RateLimiter` va `tablebase` keshi 2+ instansiyada bo‘linib ketadi (Redis + NATS/job queue zarur).
6. **Kelajakda eng katta xarajat keltirib chiqaradigan qarorlar:**
   - Klient-tomon Stockfish WASM gibrid tizimisiz barcha d16–18 tahlillarni server CPU’da bajarish (server narxini 10x oshiradi).
   - Barcha foydalanuvchilar bitta egress IP’dan Lichess Syzygy va Lichess/Chess.com API’ga chiqishi (IP bloklanish xavfi).
   - Sinxron `POST /api/v1/review` arxitekturasi (asinxron navbat o‘rniga).
