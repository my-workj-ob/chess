# Shaxmat Dvigateli Chuqur Auditi (CHESS_ENGINE_AUDIT)

**Baho:** **4 / 10**

---

## 1. Dvigatel Identifikatsiyasi va Konfiguratsiyasi

| Parametr | Haqiqiy holat | Fayl / Dalil |
|---|---|---|
| Dvigatel versiyasi | **Stockfish 19** (`sf_19`, 2026-09-05) | `engines/sf19/stockfish/stockfish-windows-x86-64-universal.exe` |
| NNUE tarmoq | `nn-1a298aa575a0.nnue` (109 MiB, SFNNv16, Shared memory) | `uci` smoke-test chiqishi |
| CPU mosligi | Pentium Gold G6400 (SSE4.1+POPCNT, AVX2 yo‘q) — universal binary avtomatik moslashadi | Hardware audit + benchmark |
| Litsenziya | **GNU GPL-3.0** — alohida OS jarayoni + UCI pipe orqali SaaS uchun qonuniy toza | `docs/ENGINE_RESEARCH.md` |
| UCI parametrlari | `Threads=1`, `Hash=64MB`, `UCI_ShowWDL=true`, `MultiPV=1..5`, optional `SyzygyPath` | `backend/internal/engine/uci.go:109-125` |
| Qidiruv chegaralari | `go depth D movetime M` (`go nodes` qo‘llab-quvvatlanmaydi) | `uci.go:307-320` |

---

## 2. Engine Lifecycle Tekshiruvi (Aniq Dalillar Bilan)

| Tekshirilgan xavf | Natija | Dalil va tafsilot |
|---|---|---|
| Har bir yurishda engine qayta ishga tushirilishi | **PASS** | `engine.Pool` workerlarni oldindan ochib qayta ishlatadi (`pool.go:23-47`). |
| Keraksiz parallel engine instance'lar | **PASS (lekin nazoratsiz yuklama bor)** | Worker soni `CHESSUZ_ENGINE_WORKERS` (default `2`) bilan cheklangan, ammo `ReviewGame` barchasini egallaydi. |
| Noqonuniy FEN sababli engine qulashi | **FAIL (P0 — AUD-001)** | `TestEvaluationPerspectiveWhiteAndBlack`da opponent shoh ostidagi FEN Stockfish 19 ni `engine process exited unexpectedly` bilan qulatdi. |
| Worker crash recovery & pool shrinkage | **FAIL (P0 — AUD-003)** | `pool.go:102-111`: 2 ta tezkor restart muvaffaqiyatsiz bo‘lsa worker kanalga qaytmaydi va pool abadiy kichrayib deadlockka tushadi. |
| `pumpStdout` blocking send & `cmd.Wait` race | **FAIL (P0 — AUD-004)** | `uci.go:80, 291`: `w.lines <- scanner.Text()` `done` kanalisiz bloklanishi mumkin; `cmd.Wait()` `StdoutPipe` yopilmasdan chaqiriladi. |
| `ucinewgame` / `Clear Hash` yo‘qligi | **FAIL (P1 — AUD-013)** | `uci.go`da hech qachon `ucinewgame` yuborilmaydi — turli foydalanuvchilar o‘yinlari orasida Transposition Table va heuristikalar ifloslanadi. |
| Move history (`moves ...`) uzatilmasligi | **FAIL (P1 — AUD-013)** | `uci.go:167` faqat `position fen <FEN>` yuboradi; Stockfish takrorlanish tarixini ko‘rmaydi. |
| `Healthy()` false-positive / `w.lines` qoldiqlari | **FAIL (P1)** | Stockfish qidiruv paytida ham `isready -> readyok` qaytaradi; `Analyze` boshlanishida eski `w.lines` tozalanmaydi (`uci.go:132-157`). |
| `shouldEmit` tavtologiyasi va MultiPV aralashishi | **FAIL (P1)** | `uci.go:205`: `len(lineMap) >= minInt(multiPV, len(lineMap))` doimo `true`; PV1 chuqurligi `d+1`, PV2 esa `d` holatda qolishi mumkin. |
| `cmd.Stderr = io.Discard` va o‘qilmaydigan `w.readErr` | **FAIL (P2)** | `uci.go:45, 56, 84`: Dvigatelning barcha stderr xatolari (NNUE yo‘qligi, OOM, crash) ko‘rinmas qilib tashlangan. |
| Tezkor bekor qilish (60 tsikl) va izolyatsiya | **PASS** | `TestStressRapidCancellationAndMemoryLeak` (60 tsikl, 2.24s, 0 restart, 0 stale frame) va `TestConcurrentIsolationDifferentPositions` (12 parallel so‘rov, 0 aralashish) o‘tdi. |
| Graceful shutdown & yetim jarayonlar | **PARTIAL** | `Close()` `quit` + 1.5s keyin `Kill()` qiladi, lekin server `SIGKILL`/crash bo‘lsa Windows Job Object yo‘qligi sabab yetim `stockfish.exe` qoladi. |

---

## 3. Eng Muhim Tuzatish Talablari

1. `ParseFEN`da qat’iy pozitsiya qonuniyligini tekshirmasdan `UCIWorker.Analyze`ga hech qachon FEN yubormaslik va `UCIWorker.send`da `\r`/`\n` belgilarini rad etish.
2. `Pool` uchun background restart supervisori, `healthyWorkers` hisoblagichi va `sync.WaitGroup`li xavfsiz `Close()` yozish.
3. `pumpStdout`ni `done` kanal bilan xavfsiz to‘xtatish, `stderr`ni ring-buferga yozib loglash va `cmd.Wait()`ni faqat `pumpStdout` tugagandan keyin chaqirish.
4. `SearchRequest`ga `GameID` / `StartFEN` + `MovesUCI` qo‘shib, yangi o‘yinda `ucinewgame` yuborish hamda `position fen <start> moves ...` formatini qo‘llab-quvvatlash.
5. `uci.go:205`dagi tavtologiyani `len(lineMap) >= multiPV`ga tuzatish va `MultiPV` qatorlari orasida bir xil chuqurlikni (atomic depth snapshot) kafolatlash.
