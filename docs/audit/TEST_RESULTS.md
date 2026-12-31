# Avtomatlashtirilgan Testlar va Natijalar (TEST_RESULTS)

**Baho:** **2 / 5**

Barcha quyidagi natijalar haqiqatan ishga tushirilgan test buyruqlaridan olingan (hech bir natija soxtalashtirilmagan).

---

## 1. Mavjud + Audit Testlari Natijalari

| Test Suite | Fayl | Natija | Muhim topilmalar |
|---|---|---|---|
| **Perft Reference (10/10)** | `backend/internal/chess/audit_correctness_test.go` | **PASS (0.09s)** | Initial d1–d3 (`20, 400, 8902`), Kiwipete d1–d2 (`48, 2039`), Pos3 d1–d3 (`14, 191, 2812`), Pos5 d1–d2 (`44, 1486`) — 100% aniq. |
| **Maxsus shaxmat qoidalari (9/9)** | `backend/internal/chess/audit_correctness_test.go` | **PASS (nuqsonlarni qayd etdi)** | Underpromotion, en passant, castling-through-check, pin, double check, stalemate, insufficient material to‘g‘ri; **ammo** `halfmove=100` va `halfmove=150` ikkalasi `ongoing` qaytardi (`AUD-005`) va `halfmove=0 == halfmove=99` kesh kolliziyasi isbotlandi (`AUD-012`). |
| **Evaluation Perspective (Stockfish 19)** | `backend/internal/analysis/audit_accuracy_concurrency_test.go` | **FAIL (4/6 PASS, 2/6 FAIL)** | **P0 (`AUD-001`) isbotlandi:** Opponent shoh ostidagi noqonuniy FEN Stockfish 19 ni `engine process exited unexpectedly` bilan qulatdi. Qonuniy 4 pozitsiyada Oq/Qora baho va WDL perspektivasi to‘g‘ri (`+914`, `-877`, `+M1`, `-M1`). |
| **60-Tsikl Tezkor Bekor Qilish & Leak** | `backend/internal/analysis/audit_accuracy_concurrency_test.go` | **PASS (3.21s)** | 60 ta 35ms cancel tsikli `2.24s` da, `0` restart, `0` stale frame, goroutine `6 -> 6`, heap `0.56MB -> 0.46MB`. |
| **Parallel Izolyatsiya (12 so‘rov)** | `backend/internal/analysis/audit_accuracy_concurrency_test.go` | **PASS (0.96s)** | 2 ta turli pozitsiyada 12 parallel so‘rov 0 aralashish bilan to‘g‘ri javob qaytardi. |
| **WS Re-entrant Deadlock Tekshiruvi** | `backend/internal/api/audit_deadlock_security_test.go` | **PASS (0.44s)** | `PoolSize=1` + `previousFen` deadlock bermadi (pub-sub ajratilgani sabab). |
| **Xavfsizlik Isbot Testlari (3/3)** | `backend/internal/api/audit_deadlock_security_test.go` | **PASS (zaifliklarni isbotladi)** | (1) `X-Forwarded-For` spoofing: 20/20 so‘rov bloklanmadi (`AUD-009`); (2) CSWSH: `https://evil-attacker.example` `HTTP 101` qabul qilindi (`AUD-002`); (3) `/health` `binaryPath` maydonini oshkor qildi (`AUD-019`). |
| **Asl Unit & UCI Integration Testlari** | `chess_test.go`, `analysis_test.go`, `api_test.go`, `uci_test.go` | **PASS** | Barcha 9 ta asl test o‘tgan. |
| **Frontend TypeScript + Build** | `npm run typecheck && npm run build` | **PASS** | 0 TS xato, 29.9 kB page bundle. |
| **Jonli Brauzer E2E & Multi-Viewport QA** | `http://localhost:3000` (1440px, 1024px, 390px) | **PARTIAL / DEFECTS FOUND** | 0 console error, Opera Game/Kasparov–Topalov/Syzygy ishladi; lekin WCAG 3.81:1 kontrast, mobil `<44px` tugmalar, `OQLARQORALAR`, auto-scroll yo‘qligi va `Best Move` tugmasi muammosi aniqlandi. |

---

## 2. Yetishmayotgan va `NOT VERIFIED` Test Qatlamlari
- **`go test -race ./...`:** **NOT VERIFIED** (Windows hostda `gcc`/CGO yo‘qligi sabab). Linux CI runnerda `-race` majburiy yoqilishi shart.
- **Frontend Unit & Component Testlari (Vitest / React Testing Library):** Mavjud emas (`0` ta test).
- **Avtomatlashtirilgan Playwright E2E Regression Suite:** Mavjud emas (jumladan `Best Move` tugmasini bosish, mobil touch, offline SW testi).
- **Engine Crash Recovery & Pool Exhaustion Unit Testi:** Mavjud emas (`AUD-003` va `AUD-004` uchun deterministik testlar yozilishi shart).
- **CI/CD (GitHub Actions):** Mavjud emas.
