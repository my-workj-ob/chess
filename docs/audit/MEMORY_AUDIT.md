# Xotira Boshqaruvi Auditi (MEMORY_AUDIT)

**Baho:** **3 / 5**

---

## 1. Amaliy Profiling Natijalari (Verified)

- **60-tsiklli tezkor bekor qilish stress testi (`TestStressRapidCancellationAndMemoryLeak`):**
  - Go Heap Alloc: `0.56 MB` → `0.46 MB` (GC dan keyin o‘sish yo‘q).
  - Goroutinelar soni: `6` → `6` (normal cancel tsiklida leak kuzatilmadi).
- **30-so‘rovli parallel burst benchmark:**
  - Go Heap Alloc: `0.95 MB` (`24` so‘rovli burstda `2.97 MB`).
- **Jonli server telemetriyasi (`/api/v1/metrics`):**
  - Faol brauzer sessiyasida Go heap: `3.6 MB`.
- **Stockfish 19 NNUE xotirasi:** `109 MiB` neyron tarmoq (`nn-1a298aa575a0.nnue`) OS **Shared Memory** orqali workerlar o‘rtasida ulashiladi — har worker uchun alohida 109 MiB dublikat qilinmaydi.

---

## 2. Aniqlangan Xotira va Resurs Sizib Chiqishi (Leak) Xavflari

| ID | Daraja | Fayl va qator | Muammo va oqibati |
|---|---|---|---|
| **AUD-004** | `P0` | `backend/internal/engine/uci.go:55, 80, 291` | `pumpStdout` `w.lines <- scanner.Text()` `done` kanalisiz bloklanadi. `drainUntilBestMove` timeoutga tushsa yoki `Close()` paytida 1024-bufer to‘lsa, goroutine va `1 MB` scanner buferi **abadiy leak** bo‘ladi. |
| **AUD-003** | `P0` | `backend/internal/engine/pool.go:83-129` | `Pool.Close()` paytida `StartUCIWorker` bilan parallel qayta ishga tushgan `stockfish.exe` bola jarayoni **yetim OS jarayoni** (`~100+ MB` RAM) sifatida qolib ketishi mumkin. Shuningdek Windows Job Object yo‘qligi sabab server qulaganda barcha Stockfish jarayonlari xotirada qoladi. |
| **AUD-009** | `P1` | `backend/internal/api/ratelimit.go:36-71` | `rl.buckets` xaritasida maksimal element limiti yo‘q; `X-Forwarded-For` soxtalashtirib 5 daqiqada millionlab noyob IP yuborilsa Go server **OOM** bo‘ladi va tozalash paytida global `rl.mu` uzoq bloklanadi. |
| **AUD-011** | `P1` | `backend/internal/api/importer.go:169, 211`, `tablebase/syzygy.go:159` | Upstream JSON oqimlari `io.LimitReader`siz o‘qiladi; katta Chess.com oylik arxivi bir nechta parallel so‘rovda server RAM’ini to‘ldirishi mumkin. |
| **AUD-019** | `P2` | `web/public/sw.js:29-35` | Service Worker barcha same-origin `GET` javoblarni limit va tozalanishsiz `chessuz-shell-v1` keshiga yozadi (brauzer saqlash kvotasining o‘sishi). |
| **AUD-016** | `P2` | `backend/internal/tablebase/syzygy.go:189-199` | `c.order = c.order[1:]` kesish slice backing arrayini bo‘shatmaydi va TTL yo‘q. |

---

## 3. Kam Resursli Qurilmalar Bahosi (6 GB RAM / Eski Core i3 / Pentium G6400)
- **Mavjud host (Pentium G6400 2C/4T, 8 GB RAM):** 2 worker × 64 MB hash + 109 MiB shared NNUE + ~4 MB Go backend ≈ **~250–300 MB** umumiy server RAM. Bu 6–8 GB RAM’li mashinalar uchun juda tejamkor.
- **Xavf:** Agar `CHESSUZ_ENGINE_WORKERS` noto‘g‘ri yuqori qo‘yilsa yoki `AUD-004`/`AUD-009`/`AUD-011` orqali leak/OOM yuz bersa, 6 GB RAM tizim tezda swapga tushadi.
