# Bosqichma-Bosqich Tuzatish va Rivojlantirish Yo‘l Xaritasi (IMPROVEMENT_ROADMAP)

Ushbu roadmap auditda aniqlangan barcha `P0`–`P3` muammolarni xavf va qiymat bo‘yicha qat’iy ketma-ketlikda hal qilish uchun tuzildi.

---

## 1-Bosqich — P0 Kritik Muammolarni Bartaraf Etish (1-Hafta, Production Blockerlar)

| Tartib | Issue ID | Vazifa | Kutilayotgan natija |
|---:|---|---|---|
| 1 | `AUD-001` | `chess.ParseFEN`da qat’iy legalitet tekshiruvi (1 tadan shoh, 1/8 qatorlarda piyoda yo‘q, opponent shoh ostida emas) + `UCIWorker.send`da `\r`/`\n` bloklash. | Remote Engine Crash DoS 100% yopiladi. |
| 2 | `AUD-005` | `InspectPosition`ga `SeventyFiveMoveRule`, `FivefoldRepetition`, halfmove `>=150` (auto draw) va `>=100` (claimable draw) qo‘shish. | FIDE qoidalariga to‘liq muvofiqlik. |
| 3 | `AUD-003`, `AUD-004` | `Pool`da `WaitGroup` + background supervisor restart + `/health` `503`; `UCIWorker.pumpStdout`da `done` kanal, `stderr` ring-bufer, xavfsiz `cmd.Wait()`. | Goroutine leak, panic va pool deadlock xavfi yo‘qoladi. |
| 4 | `AUD-002`, `AUD-009` | WebSocket `InsecureSkipVerify: true` o‘rniga qat’iy Origin allowlist, WS connection/message rate limit, `TrustedProxies` asosida `X-Forwarded-For` va chegaralangan LRU `RateLimiter`. | CSWSH va rate-limit bypass yopiladi. |
| 5 | `AUD-006` | `attachMoveClassification`ni `analysis.Service` ichiga ko‘chirish, teng chuqurlikda (`before == after`) taqqoslash va faqat 1 ta yakuniy `Final: true` WS kadr yuborish. | 2x–3x CPU isrofi va chuqurlik xatoligi yo‘qoladi. |
| 6 | `AUD-007` | `tactics.go`da `Royal Skewer`ni tuzatish, barcha nurlarni tekshirish, pin-aware `isSquareAttackedBy` va SEE asosida `Brilliant`/`Sacrifice`ni qayta yozish; blunderga ijobiy motiv qo‘ymaslik. | Tahlil va taktik klassifikatsiya professional ishonchlilikka chiqadi. |
| 7 | `AUD-008` | `useChessGame.ts`da `board.move()`ni `try/catch` bilan himoyalash; `Best Move` tugmasini `beforeFen` kontekstida (reviewni o‘chirmasdan) ishlatish. | UI crash to‘liq bartaraf etiladi. |

---

## 2-Bosqich — Tahlil Aniqligi, Kesh, Xavfsizlik va Barqarorlik (2-Hafta, P1 Muammolar)

1. **Engine & Repetition Context (`AUD-013`):** `SearchRequest`ga `StartFEN + MovesUCI` qo‘shish, turli o‘yinlarda `ucinewgame` yuborish, `uci.go:205` tavtologiyasini (`len(lineMap) >= multiPV`) tuzatish, terminal motni `M1` emas `#` / `Checkmate` qilib ko‘rsatish va `score mate 0`ni to‘g‘ri ishlash.
2. **Kesh & Dedup (`AUD-012`, `AUD-014`):** Kesh kalitiga `halfmove >= 50`, engine versiyasi/konfiguratsiyasi va `minLineDepth` kiritish; `isForcedMateFrame` zaharlanishini yopish; `service.go` in-flight dedup poygalarini atomik qilish.
3. **Review Engine (`AUD-010`, `AUD-015`):** Interaktiv WS va batch Review uchun alohida pool/navbat ajratish; `ReviewGame`da fail-fast xato qaytarish; ACPL, volatility-weighted accuracy, majburiy 1-yurish filtri va streaming review progress (SSE/WS) qo‘shish.
4. **Syzygy & SSRF (`AUD-011`, `AUD-016`):** Syzygy 7-dona natijasini Oq/Qora perspektivasiga normallashtirib Stockfish bahosi bilan uyg‘unlashtirish, detached timeout `ctx` va haqiqiy LRU+TTL; `FetchChessCom` SSRF allowlist + `CheckRedirect` + `io.LimitReader`.
5. **Security Hardening (`AUD-019`):** `/health`dan `BinaryPath`/`SyzygyPath`ni olib tashlash, `/metrics`ni himoyalash va `MemStats`ni 5s keshlash, `CSP`/`HSTS` qo‘shish, `sw.js`ni faqat statik assetlar va navigate fallback bilan cheklash.

---

## 3-Bosqich — UI/UX, Mobil HCI, Variation Tree va Accessibility (3-Hafta, P1/P2)

1. **Non-Destructive Variation Tree (`AUD-017`):** Asosiy chiziqni o‘chirmasdan sideline kiritish, undo/redo va PV bo‘ylab istalgan yurishga bosib o‘tish.
2. **Mobil (`390x844`) & WCAG 2.1 AA (`AUD-018`):** Doska tagida sticky navigatsiya, `>=44x44px` touch-targetlar, pointer-events touch drag-and-drop, `#64748B` → `#94A3B8` (`>=4.5:1` kontrast), `OQLARQORALAR` sarlavha bo‘shlig‘i, Move History `scrollIntoView`, barcha dialoglarda `role="dialog"` + `Escape` + focus-trap + slider `<label>`.
3. **Design System & i18n (`AUD-022`, `AUD-023`):** `globals.css`da markazlashgan CSS tokenlar, `page.tsx`/`service.go`/`classifier.go` refaktoringi, barcha inglizcha sizishlarni to‘liq tarjima qilish, `Hal qiluvchi lahzalar`dan `-0.0%` shovqinini olib tashlash va promotion modaliga Cancel/Esc qo‘shish.

---

## 4-Bosqich — Production, Tijoriy Kengaytirish va Re-Audit (4–6-Hafta)

1. **CI/CD & Testing:** Linux GitHub Actions (`go test -race ./...`, `govulncheck`, `npm audit`, Vitest, Playwright multi-viewport E2E) va 1 000 pozitsiyali avtomatik benchmark pipeline.
2. **Persistensiya & Auth:** PostgreSQL + Redis (umumiy kesh, rate-limit, async review queue), foydalanuvchi hisoblari, Bulutli Studiyalar va kvotalar.
3. **Gibrid Engine & Pro Funksiyalar:** Klient-tomon Stockfish WASM (bepul offline tahlil) + serverda ko‘p yadroli Stockfish 19 / Obsidian / Lc0 GPU (Multi-Engine Registry), Opening Explorer DB, Rus/Kirill lokalizatsiya.
4. **Independent Re-Audit:** 1–3-bosqichlar yakunlangach xuddi shu metodologiya bilan qayta mustaqil audit o‘tkazib, ballni `44/100` → `88+/100` (`PRODUCTION READY`) ga chiqarish.
