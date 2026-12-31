# UI/UX va HCI Jonli Auditi (UI_UX_AUDIT)

**Baho:** **5 / 10**

Tekshiruv jonli ilovada (`http://localhost:3000/`) 3 ta real ekran o‘lchamida (**Desktop `1440x900`**, **Tablet `1024x768`**, **Mobile `390x844`**) va real o‘zaro ta’sirlar orqali o‘tkazildi.

---

## 1. Kuchli Tomonlar
- Zamonaviy minimalist qorong‘i estetika (`#0B0E13` / `#12161E`), ortiqcha gradient va bezaklar yo‘q.
- Yuqori aniqlikdagi Staunton SVG donalar, aniq strelkalar, click-to-move va desktop drag-and-drop silliq ishlaydi.
- Doskani aylantirish (`F` / tugma) EvalBar qiymati va belgisini buzmaydi.
- Klaviatura navigatsiyasi (`ArrowLeft`, `ArrowRight`, `Home`, `End`) tezkor ishlaydi.

---

## 2. Aniqlangan UI/UX, HCI va Accessibility Nuqsonlari

### P0 — Kritik Interaksiya Xatosi
1. **"Eng kuchli yurish" tugmasi crashi va Review o‘chishi (`AUD-008`):** `MoveExplanationCard.tsx:136-143` + `page.tsx:375-382` — blunder/xato ustida tavsiya etilgan yurishni bosish `afterFen` ustida noto‘g‘ri navbatdagi yurishni qo‘llashga urinib, avval `review`ni o‘chiradi va `chess.js` xatosini keltirib chiqaradi.

### P1 — Yuqori Darajali UX/HCI va Accessibility Nuqsonlari
2. **Mobil (`390x844`) layout va ko‘milgan navigatsiya (`AUD-018`):**
   - Sahifa balandligi `1326px` ga cho‘ziladi; yurish navigatsiya tugmalari (`|< < > >|`) `y≈1250px` da — doskadan **~800px pastda** qolib ketadi.
   - Barcha boshqaruv tugmalari WCAG 2.5.5 / Apple HIG (`44x44px`) minimal o‘lchamidan kichik: `Import` (`80x30`), til (`32x30`), sozlamalar (`30x30`), flip/reset (`30x30`), drawer yopish (`24x24`), doska kataklari (`37.8x37.8px`).
   - Mobil touch ekranlarda HTML5 `draggable` ishlamaydi (faqat tap-to-move ishlaydi).
   - PV chiziqlari o‘ng chekkada so‘z o‘rtasida kesiladi (`R>`, `Kb6 f`); Import modal tablari 2 qatorga notekis sinadi (`GM\nGame`); ichki scroll konteyneri sahifa scrolli bilan to‘qnashadi.
3. **WCAG 2.1 AA Kontrast Xatosi (`AUD-018`):**
   - `#64748B` matn `#12161E` fonida aniq **`3.81:1`** kontrast beradi — normal/kichik matn (`10–12px`) uchun majburiy **`4.5:1`** me’yoridan past!
4. **Dialog / Modal / Slider Accessibility Yetishmovchiligi (`AUD-018`):**
   - `ImportModal` va `TelemetryDrawer`da `role="dialog"`, `aria-modal="true"`, `Escape` bilan yopish, backdrop bosib yopish va focus-trap yo‘q.
   - `TelemetryDrawer`dagi 2 ta `<input type="range">` sliderda `<label for>` / `aria-label` bog‘lanmagan.
   - `EngineLinesPanel` 2..9-yurishlarni non-interactive `<span>` o‘rniga `disabled <button>` qilib chiqarib accessibility daraxtini ifloslantiradi.
5. **Barcha viewportlarda ko‘ringan komponent nuqsonlari:**
   - **`OQLARQORALAR` sarlavha to‘qnashuvi:** `GameReviewSummary.tsx:46-50`da `OQLAR` va `QORALAR` ustun sarlavhalari orasida bo‘shliq yo‘q.
   - **Move History auto-scroll yo‘q:** 87-yurishli Kasparov–Topalov yuklanganda aktiv `44. Qa7` ko‘rinmaydi, ro‘yxat `1–11` yurishda qolib ketadi va 11-qator pastda yarmidan kesiladi.
   - **Bitta ekranda ziddiyatli baho:** Live Stockfish PV `+6.03` ko‘rsatib turganda, Coach kartochkasi eski review chuqurligidagi `+5.77` va boshqa davom chizig‘ini ko‘rsatadi.
   - **Destruktiv yurish tarixi (`AUD-017`):** Oldingi ply’dan yurish qilish butun keyingi partiyani o‘chiradi.
   - **Aralash UZ/EN til sizishi:** UZ rejimida `Import`, `W/D/B`, `Threads/Hash`, `Invalid PGN/FEN syntax` va barcha ARIA matnlari inglizcha; EN rejimiga o‘tganda mavjud review Coach kartochkasi o‘zbekcha qolib ketishi kuzatildi.

### P2 / P3 — Kichik Vizual va Foydalanish Kamchiliklari
6. Desktop `1440x900` da `4px` (`904px`), Tablet `1024x768` da `153px` (`921px`) vertikal sahifa toshishi.
7. `Hal qiluvchi lahzalar`da `100%` aniqlikdagi yurishlar `-0.0%` ko‘rinishida shovqin hosil qiladi.
8. Promotion modalini (`BoardViewport.tsx:256-277`) bekor qilib bo‘lmaydi (`Esc`/Cancel yo‘q) va ply o‘zgarganda `selectedSq`/`pendingPromo` tozalanmaydi.
9. `Space` tugmasi fokusdagi tugmalar bilan to‘qnashadi; `EvalGraph`da Y/X o‘q va `aria-label` yo‘q.
10. Markazlashgan Design System tokenlari yo‘q (`150+` tarqoq hex ranglar).

---

## 3. Tasdiqlangan Skrinshot Dalillari
- Desktop (`1440x900`): `step_58_shot_1_desktop_1440_report.png`, `step_58_shot_2_desktop_1440_moves.png`
- Tablet (`1024x768`): `step_20_shot_1.png`
- Mobile (`390x844`): `step_37_shot_1_mobile_top.png`, `step_37_shot_2_mobile_report.png`, `step_37_shot_4_mobile_settings.png`, `step_32_shot_1.png`, `step_22_shot_2.png`
