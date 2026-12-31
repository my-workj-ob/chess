# Xavfsizlik va Maxfiylik Auditi (SECURITY_AUDIT)

**Baho:** **1 / 5**

Barcha tekshiruvlar faqat izolyatsiyalangan lokal test muhitida (`httptest` va `localhost`) bajarildi.

---

## 1. Amalda Isbotlangan Zaifliklar

| ID | Daraja | Zaiflik | Fayl va qator | Dalil |
|---|---|---|---|---|
| **AUD-001** | **P0** | **Remote Engine Crash DoS (Illegal FEN)** | `chess/position.go:57-77` | `TestEvaluationPerspectiveWhiteAndBlack` — opponent shoh ostidagi FEN Stockfish 19 jarayonini darhol qulatdi. |
| **AUD-002** | **P0** | **Cross-Site WebSocket Hijacking (CSWSH) & No WS Rate Limit** | `api/server.go:100, 211-213, 259` | `TestAuditSecurityFindings/WebSocketAcceptsCrossOriginEvilHost` — `Origin: https://evil-attacker.example` bilan `HTTP 101` ulandi. |
| **AUD-009** | **P1** | **`X-Forwarded-For` Rate-Limit Bypass & Map OOM** | `api/ratelimit.go:36-85` | `TestAuditSecurityFindings/RateLimitBypassViaXForwardedFor` — 10/min limitda 20 so‘rovdan `0` tasi bloklandi. |
| **AUD-010** | **P1** | **Unauthenticated CPU DoS (`POST /api/v1/review`)** | `api/server.go:159-176`, `review.go:108-159` | 1 ta 300-ply so‘rov barcha Stockfish workerlarni 120s ga to‘liq band qiladi. |
| **AUD-011** | **P1** | **Second-Order SSRF, Arbitrary Redirects & Unbounded Body Read** | `api/importer.go:35, 169, 176-184, 211`, `syzygy.go:73, 159` | `FetchChessCom` JSON’dan kelgan URLni domen tekshirmaydi; default `CheckRedirect` ichki IPga yo‘naltirilishi mumkin; `io.LimitReader` yo‘q. |
| **AUD-019a** | **P2** | **CORS `localhost:` Prefix Bypass & Wildcard Reflection** | `api/server.go:83-95, 108-115` | `strings.HasPrefix(origin, "http://localhost:")` `http://localhost:80.evil.com`ni qabul qiladi va productionda ham faol. |
| **AUD-019b** | **P2** | **Server Filesystem Path & Internal Error Disclosure** | `api/server.go:121, 150, 171, 294`, `engine/types.go:65` | `TestAuditSecurityFindings/HealthExposesBinaryPath` — `/api/v1/health` `BinaryPath` (OS foydalanuvchi nomi va katalog) hamda `SyzygyPath`ni oshkor qiladi. |
| **AUD-019c** | **P2** | **Unauthenticated STW GC DoS (`/api/v1/metrics`)** | `api/server.go:130`, `metrics/metrics.go:108` | Har bir so‘rov `runtime.ReadMemStats` (STW pauza) chaqiradi. |
| **AUD-019d** | **P2** | **Input Validation Gaps (PGN Bomb, 2x CPU Amplification, Slowloris, UCI `\n`)** | `chess/position.go:236`, `api/server.go:276, 316`, `engine/uci.go:121, 157`, `cmd/server/main.go:39` | `ParsePGN` butun 256KB+ faylni kesishdan oldin tahlil qiladi; `PreviousFEN+LastMoveUCI` `req.FEN`ga mosligi tekshirilmaydi; `RequestID` 64KB gacha aks-sado beradi; HTTP body `ReadTimeout` yo‘q; `UCIWorker.send` `\r`/`\n` filtrlamaydi. |
| **AUD-019e** | **P2** | **Missing Security Headers & Default `:8080` Bind** | `api/server.go:78-81`, `config/config.go:47` | `CSP`, `HSTS`, `Permissions-Policy` yo‘q; server barcha tarmoq interfeyslarida (`0.0.0.0:8080`) tinglaydi. |

---

## 2. Autentifikatsiya, Avtorizatsiya va Maxfiylik
- Loyihada **autentifikatsiya, sessiya boshqaruvi, foydalanuvchi izolyatsiyasi va rol modeli umuman mavjud emas**.
- Maxfiy kalitlar (API keys, DB parollar) hozircha yo‘q — lekin pullik tarifga o‘tishdan oldin JWT/session, per-user compute quota va audit logging majburiy qo‘shilishi shart.
- Tashqi bog‘liqliklar soni juda kichik (`coder/websocket`, `notnil/chess`, `chess.js`, `lucide-react`, `next`, `react`), lekin `npm audit` va `govulncheck` CI pipeline’ga kiritilmagan.
