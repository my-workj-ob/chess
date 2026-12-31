# Samaradorlik (Performance) va Kesh/Concurrency Auditi (PERFORMANCE_AUDIT)

**Baho:** **6 / 10**

---

## 1. O‘lchangan Ijobiy Ko‘rsatkichlar (Verified)
- **Birinchi kadr kechikishi (TTFR):** `< 1 ms` (Stockfish 19 d14/d18 benchmarkida `0–0.88 ms`; jonli WS orqali `1–12 ms`).
- **Hisoblash tezligi (Pentium Gold G6400, 1T, 64MB Hash):** Depth 18 da **1 016 266 NPS** o‘rtacha, **2 876 205 NPS** pik.
- **Dedup o‘tkazuvchanligi:** 30 ta bir vaqtdagi so‘rov (6 noyob FEN, 2 worker) **326 ms** da (`91.94 req/s`), 80% in-flight deduplication bilan bajarildi.
- **60-tsiklli tezkor bekor qilish stress testi:** `2.24 s`, `0` restart, `0` stale frame.
- **Frontend bundle:** Next.js production build `29.9 kB` page JS (`133 kB` first load).

---

## 2. Aniqlangan Performance & Concurrency Bo‘g‘inlari

### 2.1 CPU va Worker Pool Bo‘g‘inlari
1. **`ReviewGame` 100% Pool Starvation (`P1 — AUD-010`):** `review.go:116` `concurrency = poolSize` ochib, bitta 300-ply so‘rov bilan barcha Stockfish workerlarini 120 soniyagacha egallaydi. Interaktiv WS foydalanuvchilari to‘liq qotib qoladi.
2. **2x–3x Dublikat `attachMoveClassification` (`P0 — AUD-006`):** `server.go:283, 298` va `service.go:232-249` har bir yurishda `previousFen` tahlilini 2–3 marta ishga tushiradi va MultiPV=3 ↔ MultiPV=2 o‘rtasida `setoption` + `isready` pauzalarini yaratadi.
3. **Go `depth` + `movetime` kombinatsiyasi tufayli doimiy kesh missi (`P1`):** `movetime` chuqurlikdan oldin tugasa, past chuqurlik keshga yoziladi va keyingi har bir `depth=18` so‘rovi `entry.Depth < 18` sabab qayta hisoblanadi (`uci.go:325`, `cache.go:63`).
4. **Har bir tahlilda ortiqcha goroutine ochilishi (`service.go:130-143`):** `PieceCount > 7` (o‘yinning 95% qismi!) bo‘lganda ham Syzygy uchun goroutine va kanal ochiladi.
5. **Global 1-slotli tablebase navbati (`syzygy.go:74`):** Barcha foydalanuvchilar bitta semaphore orqali 2.5s timeout bilan navbatga tiziladi.
6. **STW GC pauzasi (`/api/v1/metrics`):** `metrics.go:108` har bir HTTP so‘rovda `runtime.ReadMemStats` chaqirib, barcha Go goroutinelarini to‘xtatadi.

### 2.2 Kesh va Concurrency Nuqsonlari (Phase 8)
| Tekshirilgan omil | Holat | Dalil |
|---|---|---|
| 50-yurish halfmove hisoblagichi kesh kalitida | **FAIL (`AUD-012`)** | `halfmove=0` va `halfmove=99` bir xil kalit beradi (testda isbotlandi). |
| Dvigatel versiyasi / konfiguratsiyasi kesh kalitida | **FAIL (`AUD-012`)** | `cacheKey` faqat `normalizedFEN|mpv=N`. |
| `MoveTime` in-flight dedup kalitida | **FAIL (`AUD-012`)** | 100ms so‘rov 15s so‘rovni kesib qo‘yadi. |
| Sayoz mat bilan kesh zaharlanishi | **FAIL (`AUD-012`)** | `isForcedMateFrame` past chuqurlikdagi M9 bilan chuqurroq qidiruvni 1 soat bloklaydi. |
| `MultiPV` to‘liqligi tekshiruvi | **FAIL (`AUD-012`)** | `frame.Depth = max(Depth)` va `len(Lines) < multiPV` keshga yoziladi; `mpv=5` keshi `mpv=2`ga xizmat qilmaydi. |
| In-flight dedup poygalari | **FAIL (`AUD-014`)** | Birinchi obunachi ulanishidan oldin job bekor qilinishi va bekor qilingan job 3.5s davomida yangi so‘rovlarni qulatishi mumkin. |
| WS `activeCancel` out-of-order kadrlar | **FAIL (`AUD-014`)** | Eski goroutine bekor qilingach kutmasdan yangi `go func()` ochiladi. |
| Frontend mount HTTP vs WS poygasi | **FAIL (`AUD-020`)** | `useAnalysisStream.ts:144-181`: depth-16 HTTP fallback chuqurroq WS kadrini ustidan yozishi mumkin; fixed 1.5s reconnect (backoff yo‘q). |
| 100 ta tezkor yurish & 60-tsikl cancel stress | **PASS** | 60 ta tezkor 35ms cancel tsikli 2.24s da, 0 stale frame va 0 restart bilan o‘tdi; brauzerda 16+ tezkor navigatsiyada qotish kuzatilmadi. |
| **Go Race Detector (`-race`)** | **NOT VERIFIED** | Windows muhitida `gcc`/CGO yo‘qligi sabab ishga tushirilmadi. |
