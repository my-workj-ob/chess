# Aniqlangan Barcha Muammolar Reestri (ISSUES)

Jami: **8 ta P0 (Critical)**, **10 ta P1 (High)**, **5 ta P2 (Medium)**, **4 ta P3 (Low)**, **6 ta Improvement**.

---

## P0 — CRITICAL

### AUD-001 — Noqonuniy FEN qabul qilinishi va Stockfish jarayonining masofadan qulashi (Remote Engine Crash DoS)
- **Severity:** `P0 — Critical`
- **Fayl va qator:** `backend/internal/chess/position.go:57-77`, `backend/internal/engine/uci.go:167`
- **Muammo tavsifi:** `ParseFEN` faqat `notnil/chess` sintaksis parseriga tayanadi, ammo yurish navbati bo‘lmagan tomonning shohi allaqachon shoh ostida bo‘lgan (yoki shohlar soni noto‘g‘ri / 1-8 gorizontalda piyoda bo‘lgan) noqonuniy pozitsiyalarni rad etmaydi.
- **Asosiy sabab:** `notnil/chess` `FEN()` funksiyasi opponent shoh xavfsizligini tekshirmaydi; `ParseFEN` qo‘shimcha qonuniylik validatsiyasi bajarmasdan FENni Stockfish 19 ga yuboradi.
- **Foydalanuvchiga ta’siri:** Har qanday foydalanuvchi yoki hujumchi bitta so‘rov bilan Stockfish worker jarayonini qulatib, butun platforma tahlilini ishdan chiqarishi mumkin.
- **Qayta kuzatish usuli:** `POST /api/v1/analyze` ga `{"fen":"4k3/pppp1ppp/8/8/8/8/PPPPQPPP/4K3 w - - 0 1"}` yuborish (oqlar navbati, qora shoh `e8` oq farzin `e2` hujumi ostida).
- **Dalil:** `TestEvaluationPerspectiveWhiteAndBlack` testi (`backend/internal/analysis/audit_accuracy_concurrency_test.go:68`) — `analyze failed: engine process exited unexpectedly`.
- **Tavsiya etilgan yechim:** `ParseFEN` ichida har bir tomon uchun aniq 1 ta shoh borligini, 1/8-qatorlarda piyoda yo‘qligini va `IsSideInCheck(pos, pos.Turn().Other()) == false` ekanini qat’iy tekshirish.
- **Tuzatish murakkabligi:** Past (1–2 soat) | **Regression xavfi:** Past.

### AUD-002 — Cross-Site WebSocket Hijacking (CSWSH) va `/ws/analyze` da rate-limit yo‘qligi
- **Severity:** `P0 — Critical`
- **Fayl va qator:** `backend/internal/api/server.go:100, 211-213, 259-315`
- **Muammo tavsifi:** `websocket.AcceptOptions{InsecureSkipVerify: true}` barcha Origin tekshiruvini o‘chiradi; `/ws/` middleware rate-limiterdan chiqarilgan; ulanishlar soni va xabar chastotasi cheklanmagan.
- **Asosiy sabab:** Lokal ishlab chiqish qulayligi uchun xavfsizlik tekshiruvi o‘chirib qo‘yilgan va `docs/ARCHITECTURE.md:50` dagi talab amalga oshirilmagan.
- **Foydalanuvchiga ta’siri:** Begona veb-sayt foydalanuvchi brauzeridan yashirincha `/ws/analyze` ga ulanib, serverning 100% CPU resursini o‘g‘irlashi yoki DoS qilishi mumkin.
- **Qayta kuzatish usuli:** `Origin: https://evil-attacker.example` headeri bilan `/ws/analyze` ga ulanish.
- **Dalil:** `TestAuditSecurityFindings/WebSocketAcceptsCrossOriginEvilHost` — `HTTP 101` bilan muvaffaqiyatli ulandi.
- **Tavsiya etilgan yechim:** `OriginPatterns` ni `cfg.AllowedOrigins` asosida tekshirish, WS handshake’ni rate-limit qilish, IP va global max WS ulanish limitini hamda har bir ulanishda yagona worker-loop + xabar limitini joriy etish.
- **Tuzatish murakkabligi:** O‘rta (3–4 soat) | **Regression xavfi:** Past.

### AUD-003 — `Pool.returnOrReplace` vs `Pool.Close` TOCTOU Panic va Workerlarning Doimiy Yo‘qolishi
- **Severity:** `P0 — Critical`
- **Fayl va qator:** `backend/internal/engine/pool.go:62, 83-129`, `backend/internal/api/server.go:118-128`
- **Muammo tavsifi:** `returnOrReplace` `p.mu`ni bo‘shatgach `p.workers` kanaliga yozadi — bu vaqtda `Close()` kanalni yopsa `send on closed channel` panikasi yuz beradi. Shuningdek, 2 ta ketma-ket restart muvaffaqiyatsiz bo‘lsa worker kanalga qaytmaydi, xato loglanmaydi, `p.size` o‘zgarmaydi va pool abadiy deadlock holatiga tushadi, `/api/v1/health` esa baribir `200 OK` qaytaraveradi.
- **Asosiy sabab:** Kanal yopilishi va qayta ishga tushirish hayot sikli atomik sinxronlanmagan; background supervisor mavjud emas.
- **Foydalanuvchiga ta’siri:** Gracefull shutdown paytida server panikasi yoki vaqtincha resurs taqchilligidan keyin barcha tahlillar abadiy qotib qolishi.
- **Qayta kuzatish usuli:** Shutdown paytida aktiv qidiruvni bekor qilish yoki `StartUCIWorker` xato berganda pool holatini tekshirish.
- **Dalil:** Statik kod tahlili (`pool.go:84-122`).
- **Tavsiya etilgan yechim:** `p.mu` + `sync.WaitGroup` bilan xavfsiz yopish, restartni exponential backoff’li fon supervisoriga o‘tkazish, `healthyWorkers == 0` da `/health`dan `503 Service Unavailable` qaytarish.
- **Tuzatish murakkabligi:** O‘rta (4–6 soat) | **Regression xavfi:** O‘rta.

### AUD-004 — `UCIWorker.pumpStdout` Bloklanuvchi Kanal va `os/exec.Cmd.Wait` Race (Goroutine & Xotira Leaki)
- **Severity:** `P0 — Critical`
- **Fayl va qator:** `backend/internal/engine/uci.go:55, 75-84, 275-305`
- **Muammo tavsifi:** `pumpStdout` ichida `w.lines <- scanner.Text()` `done` kanalisiz bloklanuvchi yozish qiladi. `drainUntilBestMove` timeoutga tushsa yoki `Close()` chaqirilsa, 1024-elementli bufer to‘lganda `pumpStdout` abadiy osilib qoladi (goroutine + 1MB bufer leaki). Bundan tashqari `Close()` `StdoutPipe` o‘qilayotgan paytda `cmd.Wait()` chaqiradi (Go `os/exec` shartnomasining buzilishi).
- **Asosiy sabab:** Bekor qilish signali (`done chan struct{}`) yo‘qligi va `Close()`da `w.mu` ushlanmaganligi.
- **Foydalanuvchiga ta’siri:** Uzoq ishlovchi serverda worker qayta ishga tushganda goroutine va RAM o‘sib borishi, kutilmagan pipe xatolari.
- **Qayta kuzatish usuli:** Yuqori tezlikda `info` chiqarayotgan Stockfish jarayonini o‘qimasdan `Close()` chaqirish.
- **Dalil:** Statik kod tahlili (`uci.go:80, 282-304`).
- **Tavsiya etilgan yechim:** `select { case w.lines <- text: case <-w.done: return }` qo‘shish, `pumpStdout` tugashini kutib keyin `cmd.Wait()` chaqirish, `w.stderr` ni cheklangan buferda loglash.
- **Tuzatish murakkabligi:** O‘rta (3–4 soat) | **Regression xavfi:** O‘rta.

### AUD-005 — FIDE 75-Yurish va 5-Takrorlanish Avtomatik Duranglarining O‘tkazib Yuborilishi
- **Severity:** `P0 — Critical`
- **Fayl va qator:** `backend/internal/chess/position.go:124-131`
- **Muammo tavsifi:** `InspectPosition` `nc.SeventyFiveMoveRule` va `nc.FivefoldRepetition` holatlarini tekshirmaydi; `nc.FiftyMoveRule` va `nc.ThreefoldRepetition` esa `notnil/chess`da faqat `EligibleDraws()` orqali ko‘rinadi (`game.Method()` hech qachon ularga o‘tmaydi).
- **Asosiy sabab:** `notnil/chess` v1.10 API’sida claimable va automatic duranglar farqi hisobga olinmagan.
- **Foydalanuvchiga ta’siri:** 75-yurish qoidasi bo‘yicha rasman tugagan durang partiya `ongoing` deb baholanadi va dvigatel noto‘g‘ri `+5.0` baho ko‘rsatadi.
- **Qayta kuzatish usuli:** `halfmove=150` bo‘lgan FENni (`4k3/8/8/8/8/8/4R3/4K3 w - - 150 85`) `ParseFEN`ga yuborish.
- **Dalil:** `TestSpecialChessRulesAndEdgeCases/FiftyMoveVsSeventyFiveMoveAudit` — `Halfmove=150 (75-move mandatory) reported outcome=ongoing`.
- **Tavsiya etilgan yechim:** FEN halfmove hisoblagichi `>= 150` da avtomatik durang, `>= 100` da `claimableDraw` bayrog‘i qo‘shish; `nc.SeventyFiveMoveRule` va `nc.FivefoldRepetition`ni switch’ga qo‘shish.
- **Tuzatish murakkabligi:** Past (2 soat) | **Regression xavfi:** Past.

### AUD-006 — `attachMoveClassification` da Chuqurlik Tafovuti va 2x–3x Dublikat Hisoblash
- **Severity:** `P0 — Critical`
- **Fayl va qator:** `backend/internal/api/server.go:280-312, 333-342`, `backend/internal/analysis/service.go:195, 232-249`
- **Muammo tavsifi:** (1) `beforeFrame` chuqurligi `<= 14` (`700ms`) bilan cheklangan, `afterFrame` esa `18–26` (`3.5–15s`) — har xil chuqurliklarni taqqoslash soxta blunder/mistake yaratadi. (2) `onFrame` qiymat nusxasini o‘zgartirgani uchun `finalFrame.Classification` doimo `nil` qaytadi va `server.go:298` `attachMoveClassification`ni **ikkinchi marta** (Syzygy kechikkanida **uchinchi marta**) ishga tushirib, dublikat `Final: true` WS kadr yuboradi.
- **Asosiy sabab:** Klassifikatsiya transport qatlamiga (`api/server.go`) noto‘g‘ri ko‘chirilgan va by-value callback semantikasi inobatga olinmagan.
- **Foydalanuvchiga ta’siri:** Noto‘g‘ri yurish baholari, bir xil yurish uchun 2–3 barobar ortiqcha server CPU sarfi va UI’da miltillovchi/ziddiyatli natijalar.
- **Qayta kuzatish usuli:** Har qanday yurish qilib WebSocket tarmoq kadrlarini kuzatish.
- **Dalil:** Statik tahlil (`server.go:283, 298-305`, `service.go:232-249`) va UI auditor kuzatuvi (Coach kartochkasida `+5.77`, PVda `+6.03`).
- **Tavsiya etilgan yechim:** `attachMoveClassification`ni `analysis.Service` ichiga o‘tkazish, `beforeFrame` va `afterFrame`ni bir xil chuqurlik/vaqt byudjetida taqqoslash va har bir so‘rovda faqat **1 ta** yakuniy `Final: true` kadr yuborish.
- **Tuzatish murakkabligi:** O‘rta (4–6 soat) | **Regression xavfi:** O‘rta.

### AUD-007 — Royal Skewer→Pin Xatosi va Noto‘g‘ri `Brilliant` / `Sacrifice` Klassifikatsiyasi
- **Severity:** `P0 — Critical`
- **Fayl va qator:** `backend/internal/chess/tactics.go:122-153`, `backend/internal/chess/position.go:167`, `backend/internal/analysis/classifier.go:158-164`
- **Muammo tavsifi:** (1) `PieceValueCP(King) == 0` bo‘lgani uchun shoh oldinda, farzin/rux orqada turgan barcha Royal Skewerlar `backVal > frontVal` shartiga tushib **`MotifPin` (Bog‘lash)** deb noto‘g‘ri belgilanadi. (2) `MotifSacrifice` `!defendedByUs` talab qiladi va pinlarni/promotsiyani tekshirmaydi: natijada `e7xd8=Q` (piyoda bilan rux urib farzin chiqarish) yoki `+15` ustunlikda dona berib yuborish **`Brilliant !!`** oladi, klassik himoyalangan qurbonliklar (`Qxh7+`, `Bxh7+`, `Bxf7+`) esa o‘tkazib yuboriladi; qo‘pol xato (blunder) ham `"Dona qurbonligi"` nishonini oladi.
- **Asosiy sabab:** Shoh qiymati `0` deb qabul qilingan; taktik detektor qonuniy qayta urish va SEE (Static Exchange Evaluation) hisoblamaydi.
- **Foydalanuvchiga ta’siri:** Professional shaxmatchi va murabbiy tahlilga bo‘lgan ishonchini darhol yo‘qotadi.
- **Qayta kuzatish usuli:** Rux bilan shoh-farzin chiziqli zarbasi (`Skewer`) yoki `e7xd8=Q` pozitsiyasini tahlil qilish.
- **Dalil:** Kod mantiqi isboti (`position.go:167`, `tactics.go:126-153`, `classifier.go:158-164`).
- **Tavsiya etilgan yechim:** `detectSliderPinOrSkewer`da `frontPiece.Type() == nc.King` holatini alohida `MotifSkewer` qilish, barcha nurlarni tekshirish; `Brilliant` uchun SEE + yagona yutuq/saqlanish talabi + blunder/forced-move filtrini joriy etish; blunderlarga ijobiy motiv badge’larini qo‘ymaslik.
- **Tuzatish murakkabligi:** Yuqori (1–2 kun) | **Regression xavfi:** O‘rta.

### AUD-008 — `MoveExplanationCard`dagi "Eng kuchli yurish" Tugmasi Bosilganda Xatolik va Review O‘chib Ketishi
- **Severity:** `P0 — Critical`
- **Fayl va qator:** `web/src/components/MoveExplanationCard.tsx:136-143`, `web/src/app/page.tsx:375-382`, `web/src/hooks/useChessGame.ts:47`
- **Muammo tavsifi:** Xato (`inaccuracy`/`mistake`/`blunder`) qilingan ply’da ko‘rsatiladigan `"Eng kuchli yurish"` tugmasi `beforeFen` uchun qonuniy bo‘lgan `bestMoveUci`ni `afterFen` (keyingi yurish holati) ustida o‘ynashga urinadi. `page.tsx:377` avval `setReview(null)` bilan butun tahlil hisobotini o‘chirib yuboradi, so‘ng `chess.js` v1.4 `board.move()` noqonuniy yurish sabab uncaught exception tashlaydi.
- **Asosiy sabab:** Tugma joriy ply’dan 1 ply orqaga (`currentPly - 1`) qaytmasdan yurishni qo‘llaydi va `makeMove` ichida `board.move()` `try/catch` bilan o‘ralmagan.
- **Foydalanuvchiga ta’siri:** Foydalanuvchi xatosining to‘g‘ri variantini ko‘rmoqchi bo‘lib tugmani bosganda ilova qulaydi va butun Game Review yo‘qoladi.
- **Qayta kuzatish usuli:** Har qanday partiyada blunder ply’ni ochib, tushuntirish kartochkasidagi yashil `Eng kuchli yurish` tugmasini bosish.
- **Dalil:** Statik kod tahlili (`MoveExplanationCard.tsx:136-143`, `useChessGame.ts:47`).
- **Tavsiya etilgan yechim:** `board.move()`ni `try/catch` bilan himoyalash; tugma bosilganda `beforeFen`ga qaytib (yoki variation preview rejimida) muqobil yurishni ko‘rsatish va `review`ni o‘chirmaslik.
- **Tuzatish murakkabligi:** Past (2 soat) | **Regression xavfi:** Past.

---

## P1 — HIGH

### AUD-009 — `X-Forwarded-For` Spoofing Orqali Rate-Limit Bypass va Cheksiz Xotira O‘sishi
- **Severity:** `P1 — High` | **Fayl:** `backend/internal/api/ratelimit.go:36-85`
- **Dalil:** `TestAuditSecurityFindings/RateLimitBypassViaXForwardedFor` — `20 requests with spoofed X-Forwarded-For on rateLimit=10/min => blocked=0`.
- **Yechim:** Faqat sozlangan `TrustedProxies` CIDR’laridan kelgan `X-Forwarded-For`ni o‘qish; `rl.buckets` ga maksimal o‘lcham va LRU tozalash qo‘shish.

### AUD-010 — Autentifikatsiyasiz `POST /api/v1/review` Orqali 100% Engine Pool Starvation (CPU DoS)
- **Severity:** `P1 — High` | **Fayl:** `backend/internal/api/server.go:159-176`, `backend/internal/analysis/review.go:108-159`
- **Dalil:** Bitta 300-ply PGN so‘rovi `concurrency = poolSize` bilan barcha Stockfish workerlarni 120 soniyagacha to‘liq band qiladi va barcha jonli WebSocket foydalanuvchilarini to‘xtatib qo‘yadi.
- **Yechim:** Interaktiv WS va batch Review uchun alohida pool/prioritet navbati, global max concurrent review limiti va foydalanuvchi kvotalari.

### AUD-011 — Second-Order SSRF, Cheklanmagan Redirect va `io.LimitReader`siz Upstream JSON OOM
- **Severity:** `P1 — High` | **Fayl:** `backend/internal/api/importer.go:35, 169, 176-184, 211`, `backend/internal/tablebase/syzygy.go:73, 159`
- **Dalil:** `FetchChessCom` `latestArchive` URL’ini domen/sxema tekshirmasdan yuklaydi; default HTTP client 10 tagacha redirectga ergashadi; javob hajmi cheklanmagan.
- **Yechim:** `https://api.chess.com/pub/` allowlist, `CheckRedirect` cheklovi va barcha upstream `resp.Body`larda `io.LimitReader` (masalan, 4 MB).

### AUD-012 — Kesh Kaliti va Zaharlanish Nuqsonlari (`halfmove`, `MoveTime`, `isForcedMateFrame`, `max(Depth)`)
- **Severity:** `P1 — High` | **Fayl:** `backend/internal/chess/position.go:80-86`, `backend/internal/analysis/cache.go:42, 62, 71`, `backend/internal/analysis/service.go:171`
- **Dalil:** `TestSpecialChessRulesAndEdgeCases/CacheKeyIgnoresHalfmoveClockAudit` — `halfmove=0` va `halfmove=99` bir xil kesh kaliti beradi; `isForcedMateFrame` sayoz M9 natijasi bilan chuqur qidiruvni 1 soat bloklaydi; `jobKey` `MoveTime`ni kiritmagani uchun 100ms so‘rov 15s so‘rovni kesib qo‘yadi.
- **Yechim:** Kesh kalitiga `halfmove` (`>=50`), dvigatel versiyasi/konfiguratsiyasi va `minLineDepth` qo‘shish; to‘liq `MultiPV` tugamagan kadrlarni keshlamaslik; `MoveTime`ni `max` qilib birlashtirish.

### AUD-013 — `ucinewgame` Yo‘qligi, Repetition Tarixi Ko‘rligi, `uci.go:205` Tavtologiyasi va `M1`/`M0` Xatolari
- **Severity:** `P1 — High` | **Fayl:** `backend/internal/engine/uci.go:142-227, 373-404`, `backend/internal/analysis/service.go:451-480`
- **Dalil:** Turli o‘yinlar orasida `ucinewgame` yuborilmaydi (TT ifloslanishi); `position fen` `moves ...` tarixisiz yuboriladi (Stockfish 3-takrorlanishni ko‘rmaydi); `len(lineMap) >= minInt(multiPV, len(lineMap))` doimo `true`; tugagan mot `M1` (`ScoreMate: ±1`) deb ko‘rsatiladi; `mate 0` esa `50.0% / -M0` beradi.
- **Yechim:** Yangi partiyada `ucinewgame`, `moves` tarixini qo‘llash, `len(lineMap) >= multiPV` tuzatishi va terminal mot uchun alohida `OutcomeCheckmate` ko‘rinishi.

### AUD-014 — `analysis/service.go` In-Flight Dedup Poygalari va Shared Slice Mutatsiya Xavfi
- **Severity:** `P1 — High` | **Fayl:** `backend/internal/analysis/service.go:172-186, 261-277, 310-370`
- **Dalil:** `runJob` birinchi obunachi ro‘yxatdan o‘tishidan oldin boshlanadi; bekor qilingan job `s.inflight`dan darhol o‘chirilmagani uchun 3.5s davomida yangi so‘rovlarni `context.Canceled` bilan qulatadi; `broadcast` bitta nusxani barcha obunachilarga uzatadi.
- **Yechim:** Birinchi obunachini `inflightMu` ostida atomik ulash, bekor qilganda `delete(s.inflight, job.key)` bajarish va har obunachi uchun chuqur nusxa (`cloneSearchFrame`) uzatish.

### AUD-015 — `ReviewGame` Xatolarni Yutishi, Sayoz Depth 13, Majburiy Yurishlar va ACPL Yo‘qligi
- **Severity:** `P1 — High` | **Fayl:** `backend/internal/analysis/review.go:88-162, 219-237`, `backend/internal/analysis/classifier.go:48-206`
- **Dalil:** `review.go:159` `ctx.Err() == nil` bo‘lganda worker xatosini yutib, nolga teng `Frame{}` bilan noto‘g‘ri aniqlik chiqaradi; majburiy 1-yurish `100%` aniqlik bilan hisoblanadi; `MultiPV == 1`da `Great` hech qachon ishlamaydi; ACPL va vaznli aniqlik formulasi yo‘q.
- **Yechim:** Xatoda darhol fail-fast qilish, majburiy/kitob yurishlarini aniqlikdan ajratish, ACPL va volatility-weighted accuracy qo‘shish, review chuqurligini izchil boshqarish.

### AUD-016 — Syzygy Tablebase va Stockfish Qarama-Qarshiligi, Perspektiva Xatosi va Context Poisoning
- **Severity:** `P1 — High` | **Fayl:** `backend/internal/tablebase/syzygy.go:84-120, 189-199`, `backend/internal/analysis/service.go:130-241`
- **Dalil:** Syzygy `draw`/`loss` (navbatdagi tomon nuqtayi nazaridan) Stockfishning `+6.0` (oqlar nuqtayi nazaridan) bahosi bilan uyg‘unlashtirilmagan; `fetchRemote` birinchi so‘rovchi `ctx`idan foydalanib boshqa kutuvchilarni bekor qiladi; kesh FIFO (hujjatda LRU deyilgan).
- **Yechim:** Syzygy natijasini Oq/Qora perspektivasiga o‘girib ustun manba sifatida ishlatish, ajratilgan timeout `ctx` va haqiqiy LRU+TTL kesh.

### AUD-017 — Destruktiv Yurish Tarixi (Variation Tree va Undo Yo‘qligi)
- **Severity:** `P1 — High` | **Fayl:** `web/src/hooks/useChessGame.ts:53-70`
- **Dalil:** 40-yurishli partiyada 10-yurishga qaytib 1 ta variant sinab ko‘rilsa, 11–40-yurishlar va Game Review butunlay o‘chib ketadi.
- **Yechim:** Daraxtsimon variation strukturasi (mainline + sidelines) va non-destructive exploration rejimi.

### AUD-018 — Mobil HCI, WCAG 2.1 AA Kontrast (`3.81:1`), Auto-Scroll va Dialog Accessibility Nuqsonlari
- **Severity:** `P1 — High` | **Fayl:** `web/src/app/page.tsx`, `web/src/components/{MoveHistoryPanel,GameReviewSummary,ImportModal,TelemetryDrawer,BoardViewport}.tsx`
- **Dalil:** Jonli brauzer auditi (`390x844`, `1440x900`): `#64748B` on `#12161E` = **`3.81:1`** (WCAG AA `4.5:1` fail); mobil tugmalar `24–38px` (`<44px`); navigatsiya doskadan `800px` pastda; `OQLARQORALAR` sarlavha to‘qnashuvi; Move History aktiv yurishga auto-scroll qilmaydi; modallarda `role="dialog"`, `Escape` yopish va focus-trap yo‘q; HTML5 drag mobil touchda ishlamaydi.
- **Yechim:** Mobil sticky doska+navigatsiya tartibi, `>=44px` touch-targetlar, muted rangni `#94A3B8` (`6.7:1`) ga ko‘tarish, `scrollIntoView`, `role="dialog"` + `Escape` + focus trap, pointer-events drag-and-drop.

---

## P2 — MEDIUM & P3 — LOW

| ID | Daraja | Fayl va qator | Qisqa tavsif |
|---|---|---|---|
| **AUD-019** | `P2` | `server.go:78-133`, `metrics.go:108`, `sw.js:18-38` | `/health` `BinaryPath`ni oshkor qiladi; `/metrics` autentifikatsiyasiz STW `ReadMemStats` chaqiradi; CORS `localhost:` prefiks xatosi; CSP/HSTS yo‘q; `sw.js` barcha javoblarni cheksiz keshlaydi. |
| **AUD-020** | `P2` | `useAnalysisStream.ts:59-181` | Mountda HTTP depth-16 fallback chuqurroq WS kadrini ustidan yozishi mumkin; fixed `1500ms` reconnect (backoff yo‘q); bo‘sh `requestId` qabul qilinadi. |
| **AUD-021** | `P2` | `openings.go:30-137`, `tactics.go:22,198,205` | Faqat 56 debyut, `A46`/`D02` dublikat FEN, `B50`/`E61` ECO xatoligi; `MotifDiscoveredAtk` ishlatilmagan; `MotifHangingPiece` 1-donadan keyin to‘xtaydi; `isSquareAttackedBy` pinni hisobga olmaydi. |
| **AUD-022** | `P2` | `service.go:309-338`, `page.tsx`, `docs/ARCHITECTURE.md` | God fayllar (`462–517` qator), 150+ tarqoq hex ranglar, baytma-bayt dublikat kanal kodi, `docs/` va kod o‘rtasida 3 ta tafovut, aralash UZ/EN matnlar. |
| **AUD-023** | `P2` | `review.go:287-311`, `GameReviewSummary.tsx:76-78` | `Hal qiluvchi lahzalar`da `100%` aniqlikdagi yurishlar `-0.0%` deb chiqadi va `book`/`excellent`/`good` qatorlari jadvalda ko‘rsatilmaydi. |
| **AUD-024** | `P3` | `BoardViewport.tsx:39-44, 256-277` | Promotion oynasini bekor qilib bo‘lmaydi; navigatsiyada `selectedSq`/`pendingPromo` tozalanmaydi. |
| **AUD-025** | `P3` | `page.tsx:69-98`, `EvalGraph.tsx` | `Space` tugmasi fokusdagi tugmalar bilan to‘qnashadi; Eval Graphda Y/X o‘q va ARIA yo‘q. |
| **AUD-026** | `P3` | `importer.go:185`, `position.go:271` | Chess.com importer faqat oxirgi oy arxivini o‘qiydi; custom FEN yurish raqami noto‘g‘ri hisoblanadi. |
| **AUD-027** | `P3` | `uci.go:56`, `i18n.ts`, `BoardViewport.tsx:45`, `go.mod` | O‘qilmaydigan `w.readErr`, 9 ta ishlatilmaydigan i18n kalit, `boardRef`, `headers`, backend `Lang` maydoni va `go.mod`dagi noto‘g‘ri `// indirect` belgilari. |
