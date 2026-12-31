# Tahlil Aniqligi va Baholash To‘g‘riligi Auditi (ANALYSIS_ACCURACY)

**Baho:** **5 / 15**

Bu — mijoz pul to‘lashga tayyor bo‘lgan eng muhim yo‘nalish. Tekshiruv natijasida asosiy baho perspektivasi to‘g‘ri ishlashi, biroq klassifikatsiya, taktik detektor, chuqurlik muvofiqligi va Syzygy integratsiyasida **jiddiy professional xatolar** mavjudligi aniqlandi.

---

## 1. Baho Perspektivasi va Doska Aylantirish (Verified PASS)

| Tekshiruv | Natija | Dalil |
|---|---|---|
| Oqlar farzin ustun (qoralar navbati) | **PASS** | `score=+914 cp`, `whiteWin=100.0%`, `best=Kd8` (`TestEvaluationPerspectiveWhiteAndBlack`) |
| Qoralar farzin ustun (oqlar navbati) | **PASS** | `score=-877 cp`, `whiteWin=0.0%`, `best=Kf1` |
| Oqlarda 1 yurishda mot (oqlar navbati) | **PASS** | `score=+M1`, `whiteWin=100.0%`, `best=Re8` |
| Qoralarda 1 yurishda mot (qoralar navbati) | **PASS** | `score=-M1`, `whiteWin=0.0%`, `best=Re1` |
| Doska aylantirilganda (`Flip` / `F`) baho barqarorligi | **PASS** | Jonli brauzer auditi: baho va `+` belgisi o‘zgarmadi (`+0.2` / `+0.22`), faqat vertikal segmentlar to‘g‘ri ag‘darildi. |

---

## 2. Aniqlangan Jiddiy Xatolar

### 2.1 Chuqurlik Tafovuti (`beforeFrame` ≤ 14 vs `afterFrame` 18–26) — P0 (`AUD-006`)
- `api/server.go:333-342`da `attachMoveClassification` `previousFen`ni `depth <= 14, MoveTimeMs: 700` bilan baholaydi, `afterFrame` esa `depth 18–26, MoveTimeMs: 3500–15000` bilan keladi.
- Natijada 18-chuqurlikda ko‘ringan taktik zarba 14-chuqurlikda ko‘rinmagan bo‘lsa, yaxshi yurish soxta **Mistake/Blunder**ga aylanadi yoki aksincha.
- Jonli UI’da bu **bitta ekranda ziddiyatli raqamlar** ko‘rinishiga olib keldi: Stockfish PV qatori `+6.03`, uning tagidagi sharh kartochkasi esa `+5.77` ko‘rsatdi.

### 2.2 Royal Skewer → Pin Xatosi va `Brilliant` / `Sacrifice` Noto‘g‘ri Deteksiyasi — P0 (`AUD-007`)
- **`Royal Skewer` xatosi (`tactics.go:122-140`, `position.go:167`):** `PieceValueCP(King) == 0` bo‘lgani uchun shoh oldinda, farzin/rux orqada turgan barcha chiziqli zarbalar (`Skewer`) `backVal > frontVal` shartiga tushib **`Pin (Bog‘lash)`** deb xato belgilanadi.
- **Soxta `Brilliant !!` holatlari (`classifier.go:158-164`, `tactics.go:142-153`):**
  1. `e7xd8=Q` (piyoda bilan rux urib farzin chiqarish) — `movedVal` `afterBoard`dan (`900`) o‘qiladi, `capVal=500` → `900 > 600` → **Brilliant !!**
  2. `+15` yutuq pozitsiyada dona berib yuborish (`winAfter=99%`, `loss <= 1.5%`) → **Brilliant !!**
  3. Majburiy yagona yurish hujum ostidagi katakka tushsa → **Brilliant !!**
  4. Pin ostidagi raqib donasi bilan "hujum qilingan" katakka yurish → **Brilliant !!**
- **O‘tkazib yuborilgan haqiqiy `Brilliant` qurbonliklar:** `!defendedByUs` sharti tufayli klassik himoyalangan qurbonliklar (`Qxh7+`, `Bxh7+`, `Bxf7+`, `Rxf6`) **hech qachon** `Sacrifice`/`Brilliant` sifatida aniqlanmaydi; piyoda qurbonliklari (`movedVal >= 300`) va bilvosita (boshqa donani qoldirish) qurbonliklar ham ko‘rinmaydi.
- **Blunderga "Dona qurbonligi" yorlig‘i:** Farzinni bekor berib yuborgan blunder ham `MotifSacrifice` olib, `"qo'pol xato (blunder)"` + `"Dona qurbonligi"` degan ziddiyatli tushuntirish chiqaradi.

### 2.3 Mat Bahosi va Terminal Holat Xatolari — P1 (`AUD-013`)
- `buildTerminalFrame` (`service.go:456-461`) yakunlangan motga `ScoreMate: ±1` beradi. Natijada mot bo‘lgan doskada **`M1`** yozuvi va `"baho +M1"` degan noto‘g‘ri matn chiqadi.
- `score mate 0` holatida `ScoreToWhiteWinPercent` **`50.0%` (durang!)** qaytaradi va `-M0` chiqadi.
- Majburiy `+M1` ni o‘tkazib yuborib `+6.0` (WDL `99.75%`) ga tushirish `loss = 0.25%` bo‘lgani uchun **`CategoryBest ★`** oladi (`classifier.go:184-193`); `-8.0` dan 1 yurishda mot olish (`loss = 5%`) esa **`CategoryExcellent`** oladi!

### 2.4 Aniqlik (Accuracy) Formulasi, Majburiy Yurishlar va ACPL Yo‘qligi — P1 (`AUD-015`)
- **Matematik audit:** `103.1668 * exp(-0.04354 * winPctLoss) - 3.1669` va logistic `0.00368208` Lichess modeliga mos, **lekin**:
  1. `review.go:230-237` Lichess’ning volatility-weighted + harmonic o‘rtachasi o‘rniga oddiy arifmetik o‘rtacha ishlatadi va `100%` kitob (`book`) hamda majburiy (`LegalMoveCount == 1`) yurishlarni ham qo‘shib yuboradi — bu aniqlik foizini sun’iy ravishda yuqori ko‘rsatadi.
  2. **ACPL (Average Centipawn Loss)** umuman hisoblanmaydi va ko‘rsatilmaydi.
  3. `isTopMove` (`classifier.go:154-157`) `loss = 0` qilib qo‘yadi, lekin `winPercentBefore`, `winPercentAfter` va `evalDeltaCp` eski qiymatda qoladi — natijada bir obyektda `evalDeltaCp: -180` va `moveAccuracy: 100.0` birga chiqadi.
  4. `ReviewGame` (`review.go:159`) worker xatosini yutib, nol `Frame{}` bilan noto‘g‘ri aniqlik hisoblaydi.

### 2.5 Syzygy vs Stockfish Ziddiyati — P1 (`AUD-016`)
- Syzygy 7-donalik baza `draw`/`loss` (navbatdagi tomon nuqtayi nazaridan) berganda ham, asosiy `Score`, `WhiteWinPct` va sarlavha Stockfishdan olinadi (`+6.0` — *"Oqlarda hal qiluvchi ustunlik"* yonida *"Syzygy: durang"*).
- `tablebase` natijasi `ReviewGame` klassifikatsiyasiga umuman ta’sir qilmaydi.

### 2.6 AI / Deterministik Tushuntirishlar Auditi (Phase 13)
- **Ijobiy tomon:** Tashqi LLM ishlatilmagani uchun tizim **noqonuniy yurish yoki mavjud bo‘lmagan dona o‘ylab topmaydi** (0% hallutsinatsiya xavfi).
- **Salbiy tomonlar:**
  1. `MotifDiscoveredAtk` doimiy sifatida yozilgan, lekin umuman realizatsiya qilinmagan (`tactics.go:22`).
  2. `isSquareAttackedBy` bog‘langan (pinned) donalarni qonuniy himoyachi deb hisoblaydi (`tactics.go:205-279`).
  3. `BuildMoveExplanation` (`classifier.go:399`) `BestMoveSAN` bo‘sh bo‘lganda o‘ynalgan yurishning o‘zini `"biroz aniqroq edi"` deb qaytaradi.
  4. Foydalanuvchi darajasiga (yangi boshlovchi / razryadchi / grossmeyster) moslashuv yo‘q.
