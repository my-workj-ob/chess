# Shaxmat Qoidalari va Pozitsiya To‘g‘riligi Auditi (CHESS_CORRECTNESS)

**Baho:** **8 / 15**

---

## 1. Perft Reference Test Natijalari (`backend/internal/chess/audit_correctness_test.go`)

`github.com/notnil/chess` (v1.10.0) asosidagi yurish generatori rasmiy Chess Programming Wiki Perft qiymatlari bilan tekshirildi:

| Test Pozitsiya | Chuqurlik | Kutilgan tugunlar | Olingan tugunlar | Natija |
|---|---:|---:|---:|---|
| Boshlang‘ich pozitsiya | 1 | 20 | 20 | **PASS** |
| Boshlang‘ich pozitsiya | 2 | 400 | 400 | **PASS** |
| Boshlang‘ich pozitsiya | 3 | 8 902 | 8 902 | **PASS** |
| Kiwipete (rokirovka, en passant, pin, urishlar) | 1 | 48 | 48 | **PASS** |
| Kiwipete | 2 | 2 039 | 2 039 | **PASS** |
| En passant + ochilgan shoh (Position 3) | 1 | 14 | 14 | **PASS** |
| En passant + ochilgan shoh | 2 | 191 | 191 | **PASS** |
| En passant + ochilgan shoh | 3 | 2 812 | 2 812 | **PASS** |
| Promotsiya & underpromotion (Position 5) | 1 | 44 | 44 | **PASS** |
| Promotsiya & underpromotion | 2 | 1 486 | 1 486 | **PASS** |

**Xulosa:** Qonuniy pozitsiyalar ichida yurish generatsiyasi **10/10 Perft aniqligiga** ega.

---

## 2. Maxsus Qoidalar Tekshiruvi

| Qoida / Holat | Holat | Dalil / Izoh |
|---|---|---|
| Castling (shoh/farzin tomoni, shoh orqali taqiq) | **PASS** | `CastlingThroughCheckRejected` o‘tdi. |
| En passant | **PASS** | `EnPassantCapture` (`exd6`) va Perft Pos 3 o‘tdi. |
| Pawn promotion & Underpromotion (`=Q/R/B/N`) | **PASS** | Backend (`UnderpromotionToKnight`) va UI (`BoardViewport.tsx:256-277`) barcha 4 donani qo‘llaydi. Ammo UI promotion oynasida Cancel/Esc yo‘q (`AUD-024`). |
| Check, Double Check, Pinned Pieces | **PASS** | `DoubleCheckRequiresKingMove` va `PinnedPieceMoveRejected` o‘tdi. |
| Checkmate & Stalemate | **PASS** | `StalemateDetection` va Opera Game `17. Rd8#` o‘tdi (ammo terminal mot bahosi `M1` deb noto‘g‘ri ko‘rsatiladi — `AUD-013`). |
| Insufficient material | **PASS** | `InsufficientMaterialDetection` (`K+N vs K`) o‘tdi. |
| **Illegal FEN (Opponent already in check / invalid kings)** | **FAIL (P0 — AUD-001)** | `ParseFEN` noqonuniy pozitsiyani rad etmaydi va Stockfish 19 qulaydi. |
| **75-move (avtomatik) vs 50-move (da’vo)** | **FAIL (P0 — AUD-005)** | `halfmove=100` ham, `halfmove=150` ham `outcome=ongoing` qaytaradi. `InspectPosition` `SeventyFiveMoveRule`ni tekshirmaydi. |
| **Threefold (da’vo) vs Fivefold (avtomatik)** | **FAIL (P0 — AUD-005)** | `InspectPosition` `FivefoldRepetition`ni o‘tkazib yuboradi; frontend (`useChessGame.ts:30`) faqat joriy FENni yuklagani uchun `isThreefoldRepetition()` doimo `false`; backend Stockfishga yurishlar tarixini yubormaydi. |
| **Dead Position (FIDE 5.2.2 bloklangan qal’a)** | **FAIL (P2)** | Na `notnil/chess`, na `chess.js` yopiq piyoda zanjiridagi dead position’ni aniqlaydi. |
| **Undo / Redo va Variation tarixi** | **FAIL (P1 — AUD-017)** | `useChessGame.ts:53` oldingi ply’dan yurish qilinganda butun qolgan partiyani o‘chirib yuboradi; PGN variationlari yuklashda tashlab yuboriladi. |
| **Custom FEN yurish raqami** | **FAIL (P3 — AUD-026)** | `position.go:271` va `useChessGame.ts:56` `(i/2)+1` formulasi bilan boshlang‘ich `fullmove > 1` yoki qora navbatdagi FENlarda noto‘g‘ri raqam chiqaradi. |
| **Debyut katalogi (`openings.go`)** | **PARTIAL (P2 — AUD-021)** | Faqat 56 ta yozuv; `A46`/`D02` dublikat FEN; `B50`/`E61` ECO xatoligi; `openingPositionKey` en passant maydonini olib tashlaydi; jonli tahlil va PGN review o‘rtasida `book` mezonlari turlicha. |
