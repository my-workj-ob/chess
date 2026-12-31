# ChessUz — Mustaqil Texnik Audit: Ijroiya Xulosasi (Executive Summary)

**Audit sanasi:** 2026-12-30  
**Audit qamrovi:** `backend/`, `web/`, `docs/`, jonli serverlar (`:8080`, `:3000`), amaliy Perft/xavfsizlik/stress testlari, ko‘p vaqt limitli benchmarklar va 3 ta viewportda (`1440x900`, `1024x768`, `390x844`) jonli brauzer tekshiruvi.  
**Production kod o‘zgartirildimi:** Yo‘q (qat’iy read-only audit; faqat alohida audit testlari, benchmark CLI va `docs/audit/` hujjatlari qo‘shildi).

---

## Yakuniy Qaror (Final Decision)

> ### **NOT PRODUCTION READY**
>
> Loyiha funktsional MVP va kuchli texnik prototip darajasida ishlayotgan bo‘lsa-da, **8 ta hal qilinmagan P0 (Critical)** va **10 ta P1 (High)** muammo aniqlandi. Jumladan: noqonuniy FEN orqali Stockfish jarayonini masofadan qulatish (Remote Engine Crash DoS), WebSocket CSWSH himoyasizligi, `Pool` va `UCIWorker` concurrency/goroutine leak xavflari, shaxmat qoidalari (`75-move` / `fivefold` / repetition ko‘rligi) hamda tahlil aniqligidagi jiddiy xatolar (`Royal Skewer -> Pin`, noto‘g‘ri `Brilliant` baholari, `before/after` chuqurlik tafovuti, `Best Move` tugmasi crashi). Ushbu P0 muammolar bartaraf etilmaguncha platformani tijoriy foydalanuvchilarga chiqarish mumkin emas.

---

## Umumiy Baholash Jadvali

| Yo‘nalish | Maksimal ball | Olingan ball | Qisqa asos |
|---|---:|---:|---|
| Architecture | 10 | **5** | Toza modulli asos bor, ammo god-fayllar (`service.go`, `page.tsx`), 1 ta `ReviewGame` bilan 100% pool starvation, `docs/` va kod o‘rtasida 3 ta tafovut, DB/auth/engine-registry yo‘q. |
| Chess engine integration | 10 | **4** | Stockfish 19 + Shared Memory NNUE + WDL ishlaydi, lekin illegal FEN crash (P0), `Pool.returnOrReplace` TOCTOU panic & worker yo‘qolishi (P0), `pumpStdout` bloklanish leaki (P0), `ucinewgame` yo‘q. |
| Chess correctness | 15 | **8** | Perft 10/10, castling/en-passant/underpromotion/double-check to‘g‘ri; ammo opponent-in-check illegal FEN qabul qilinadi (P0), 75-yurish/5-takrorlanish o‘tkazib yuborilgan (P0), repetition tarixi va variation tree yo‘q. |
| Analysis accuracy | 15 | **5** | Perspektiva belgilari to‘g‘ri, lekin `before/after` chuqurlik tafovuti (P0), Royal Skewer→Pin xatosi (P0), Brilliant/Sacrifice noto‘g‘ri klassifikatsiyasi (P0), `ReviewGame` xatolarni yutadi, ACPL yo‘q, Syzygy vs SF qarama-qarshiligi. |
| Performance | 10 | **6** | `<1 ms` birinchi kadr, 1.01M NPS (SF19), 91.9 req/s dedup, 29.9 kB bundle; ammo `ReviewGame` poolni to‘liq band qiladi, dublikat `attachMoveClassification` 2x–3x hisoblash qiladi, MultiPV thrashing mavjud. |
| Memory management | 5 | **3** | 60-tsiklli stress testda Go heap (`0.56->0.46 MB`) va goroutinelar (`6->6`) barqaror; lekin `pumpStdout` leak (P0), `rl.buckets` cheksiz xarita (P1), upstream JSON `io.LimitReader` yo‘qligi (P1). |
| UI/UX | 10 | **5** | Minimalist dizayn va SVG doska sifatli; ammo "Eng kuchli yurish" tugmasi crash beradi (P0), mobil touch-targetlar `<44px` va navigatsiya pastda ko‘milgan, `#64748B` kontrasti `3.81:1` (WCAG fail), `OQLARQORALAR` to‘qnashuvi, auto-scroll va Esc/ARIA yo‘q. |
| Security | 5 | **1** | CSWSH (`InsecureSkipVerify: true`), `X-Forwarded-For` rate-limit bypass, autentifikatsiyasiz CPU DoS, second-order SSRF, illegal FEN crash DoS, `BinaryPath` oshkor bo‘lishi. |
| Code quality | 5 | **3** | 0 ta kod izohi va TypeScript strict build saqlangan; lekin 450–517 qatorli god-fayllar, 150+ tarqoq hex ranglar, takrorlangan kod va 12+ dead/unused elementlar bor. |
| Scalability | 5 | **1** | Barcha kesh/dedup/rate-limit jarayon ichida (in-memory), DB va job queue yo‘q, 2–5 foydalanuvchida pool starvation boshlanadi. |
| Testing | 5 | **2** | Mavjud testlar minimal edi; audit testlari bilan P0 muammolar isbotlandi. CI/CD, frontend unit/E2E avtomatlashtirish va `-race` tekshiruvi mavjud emas. |
| Production readiness | 5 | **1** | 8 ta hal qilinmagan P0, autentifikatsiya/DB/monitoring/alerting/Docker/CI yo‘q. |
| **JAMI** | **100** | **44** | **NOT PRODUCTION READY** |

---

## Audit Qamrovi va `NOT VERIFIED` Qismlar

| Yo‘nalish | Holat | Izoh |
|---|---|---|
| Full Codebase Discovery & Architecture | **VERIFIED** | Barcha `backend/`, `web/src/`, `web/public/`, `docs/` fayllari qator-baqator o‘qildi. |
| Perft & Shaxmat qoidalari | **VERIFIED** | 10 ta Perft va 9 ta maxsus qoida testi bajarildi. |
| Xavfsizlik & Concurrency dalillari | **VERIFIED** | CSWSH, XFF bypass, illegal FEN crash va 60-tsiklli stress test amalda bajarildi. |
| Go Race Detector (`go test -race`) | **NOT VERIFIED** | Windows hostda `gcc`/CGO kompilyatori yo‘qligi sabab `-race` ishga tushirilmadi; race conditionlar statik tahlil + stress test bilan tekshirildi. |
| 1 000 pozitsiyali benchmark, 3s–30s va SF9 match | **NOT VERIFIED** | Rasmiy `sf_9` release binar faylsiz; o‘rniga 16-pozitsiyali d14/d18 + 14-pozitsiyali `100ms/500ms/1000ms` representative benchmarklar bajarildi. |
| Database, Auth, Backup & Production Infra | **NOT APPLICABLE** | Loyihada ma’lumotlar bazasi, autentifikatsiya va deployment konfiguratsiyasi mavjud emas. |
| Fizik iOS/Android touch & 6GB RAM / eski i3 | **PARTIALLY VERIFIED** | 2-yadroli Pentium Gold G6400 (8 GB RAM) va `390x844` mobil emulyatsiyada sinovdan o‘tkazildi; fizik mobil qurilma test qilinmadi. |

---

## Eng Muhim 5 Ta Ustuvor Harakat (Phase 2 — Engineering & Optimization uchun)

1. **Shaxmat va Tahlil Aniqligini Tuzatish (P0):** Qat’iy FEN qonuniylik validatsiyasi (opponent-in-check/king-count/rank-1-8 pawn), `75-move`/`fivefold` draw qo‘shish, `before/after` chuqurligini tenglashtirish, `Royal Skewer` va `Brilliant/Sacrifice` mantiqini tuzatish, `ucinewgame` + move history (`moves ...`) uzatish va `Best Move` tugmasini `beforeFen`ga qaytib o‘ynaydigan qilish.
2. **Engine Pool & Concurrency Barqarorligi (P0):** `Pool.returnOrReplace` vs `Close` poygasini va worker yo‘qolishini bartaraf etish, `pumpStdout`ga `done` kanal qo‘shish, dublikat `attachMoveClassification` chaqiruvini olib tashlash, `service.go` in-flight dedup poygasini tuzatish.
3. **Xavfsizlikni Yopish (P0/P1):** WebSocket `InsecureSkipVerify: true` ni olib tashlab Origin tekshirish va WS ulanish/xabar limitini qo‘yish, `X-Forwarded-For`ni faqat ishonchli proxy’dan qabul qilish, `ReviewGame` uchun alohida past-prioritetli navbat/limit qo‘yish, `FetchChessCom` SSRF va `io.LimitReader` himoyasini qo‘shish, `BinaryPath`ni `/health`dan yashirish.
4. **Kesh Kaliti va Syzygy Muvofiqligi (P1):** Kesh kalitiga `halfmove >= 50` holati, dvigatel versiyasi va `minLineDepth` kiritish; sayoz matlar bilan kesh zaharlanishini yopish; Syzygy natijasini Stockfish bahosi va perspektivasi bilan uyg‘unlashtirish.
5. **UI/UX, Mobil HCI va Accessibility (P1):** Mobil navigatsiyani doska tagiga chiqarish, touch-targetlarni `>=44px` qilish, `#64748B` kontrastini `>=4.5:1` ga ko‘tarish, `OQLARQORALAR` sarlavhasini va Move History auto-scroll’ini tuzatish, dialoglarda `role="dialog"` / `Escape` / focus-trap qo‘shish va variation tree qo‘shish.
