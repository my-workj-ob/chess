# Kod Sifati Auditi (CODE_QUALITY_AUDIT)

**Baho:** **3 / 5**

---

## 1. Ijobiy Jihatlar
- Barcha source kodlarda **0 ta kod izohi** (`backend/` va `web/src/` bo‘yicha avtomatik audit tasdiqladi).
- Bog‘liqliklar minimal: backendda faqat 2 ta (`notnil/chess`, `coder/websocket`), frontendda 4 ta runtime paket (`next`, `react`, `chess.js`, `lucide-react`).
- `TypeScript strict: true`, `tsc --noEmit` va `go vet ./...` toza o‘tadi.
- `TODO`, `FIXME`, soxta mock ma’lumotlar production kodda yo‘q.

---

## 2. Aniqlangan Kod Sifati Nuqsonlari

### 2.1 Katta Fayllar va God Funksiyalar
| Fayl | Qatorlar | Muammo |
|---|---:|---|
| `backend/internal/analysis/service.go` | 517 | `AnalyzeStream` (154 qator) 8 ta mas’uliyatni bajaradi. |
| `backend/internal/analysis/classifier.go` | 505 | Matematik model + UZ/EN UI matn shablonlari bitta faylda. |
| `backend/internal/engine/uci.go` | 490 | `parseInfoLine` (122 qator), `Analyze` (97 qator). |
| `backend/internal/chess/tactics.go` | 481 | `DetectMoveMotifs` (138 qator), `isSquareAttackedBy` (83 qator). |
| `web/src/app/page.tsx` | 462 | `AnalysisWorkbenchPage` (430 qator, 14 ta `useState`). |
| `backend/internal/api/server.go` | 363 | `handleWebSocket` (111 qator) + biznes logikasi aralashgan. |
| `backend/internal/analysis/review.go` | 312 | `ReviewGame` (176 qator). |

### 2.2 Kod Takrorlanishi (DRY buzilishi)
- **Baytma-bayt dublikat kanal kodi (`service.go:309-338`):** `if frame.Final` shoxi va undan keyingi blok 100% bir xil 13 qatorli kod.
- **Baho formatlash (3 nusxa):** `classifier.go:335-347`, `web/src/lib/api.ts:89-101`, `EvalBar.tsx:13-29`.
- **Kategoriya rang xaritalari (3+ nusxa):** `MoveExplanationCard.tsx:15-25`, `MoveHistoryPanel.tsx:16-26`, `GameReviewSummary.tsx:14-21`, `EvalGraph.tsx:49`.
- **Klassifikatsiya yig‘ish (2 nusxa):** `review.go:172-186` va `server.go:343-355`.
- **Doska geometriya massivlari:** Ot va slayder yo‘nalishlari `tactics.go:248, 271, 289, 336, 418` da takrorlangan.
- **`"ChessUz-Analysis/1.0"` User-Agent:** 4 joyda hardcoded (`syzygy.go:133`, `importer.go:54,154,187`).

### 2.3 Hardcoded Qiymatlar va Magic Numbers
- `150+` ta tarqoq inline hex rang (`#0B0E13`, `#12161E`, `#232B38`, `#64748B` va h.k.) — markazlashgan CSS variable / design token tizimi yo‘q.
- `review.go:90-104, 142` (`depth=13/18`, `multiPv=2/3`, `MoveTimeMs=900`), `server.go:177, 333-341` (`120s`, `prevDepth=14`, `700ms`), `useAnalysisStream.ts:110, 124, 159` (`1500ms`, `8000ms`, `depth=16`), `TelemetryDrawer.tsx:48, 86-101` (`2500ms`, `10..24`, `1..5`) konfiguratsiyadan uzilgan.

### 2.4 Silent Error Swallowing (Jim Xato Yutish)
- `review.go:159-162` (non-cancel worker xatolarini yutib nol baho qaytarish — **P1**).
- `pool.go:103-113` (worker restart xatolarini loglamaslik — **P0**).
- `server.go:231` (`_ = conn.Write`), `importer.go:100,135` (`scanner.Err()` tekshirilmagan), `syzygy.go:128-154` (barcha HTTP/decode xatolari `nil`).
- Frontend: `page.tsx:62,65,154`, `TelemetryDrawer.tsx:45`, `api.ts:46,62,79` (`.catch(() => {})`).

### 2.5 Dead Code va Ishlatilmagan Elementlar
- `chess.MotifDiscoveredAtk` (`tactics.go:22`) — e’lon qilingan, hech qayerda ishlatilmaydi.
- `w.readErr` (`uci.go:56, 84`) — yoziladi, hech qayerda o‘qilmaydi.
- `uci.go:205` (`minInt`) — `len(lineMap) >= minInt(multiPV, len(lineMap))` tavtologiyasi.
- `Lang` maydoni (`service.go:23`, `review.go:19`, `server.go:40`) — qabul qilinadi, o‘qilmaydi.
- `web/src/lib/i18n.ts` da **9 ta ishlatilmaydigan kalit** (`brandSubtitle`, `depth`, `lines`, `nps`, `evalTimeline`, `copyFen`, `copyPgn`, `winProb`, `tacticalSignals`).
- `boardRef` (`BoardViewport.tsx:45`), `headers` (`useChessGame.ts:13`), `_ = forkMotifs` (`chess_test.go:62`), `go.mod:6-7` dagi noto‘g‘ri `// indirect` belgilari.
