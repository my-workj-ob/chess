# Mahsulot va Tijoriy Audit (PRODUCT_AUDIT)

**Auditor nuqtayi nazari:** Pul to‘lashga tayyor professional shaxmatchi, murabbiy va akademiya direktori.

---

## 1. Mijoz Hozirgi Holat Uchun Pul To‘laydimi?

**Qisqa javob: Hozircha YO‘Q.**

Hozirgi MVP chiroyli va tez prototip, lekin mijoz pul to‘laydigan darajaga chiqishi uchun ikki asosiy to‘siqni yengishi kerak:
1. **Ishonch (Trust):** Bitta noto‘g‘ri `"Pin"` (Royal Skewer o‘rniga), bitta soxta `"Brilliant !!"` yoki bosilganda qulaydigan `"Eng kuchli yurish"` tugmasi professional shaxmatchining ishonchini 10 soniyada yo‘q qiladi.
2. **Bepul Lichess’dan aniq ustunlik:** Lichess hozir bepul bulutli tahlil, to‘liq variation daraxti, 100M+ partiyali Opening Explorer, Studiyalar va mobil ilova beradi.

---

## 2. Isbotlangan Ustunliklar vs. Taxminiy Ustunliklar

| Ustunlik | Holat | Izoh |
|---|---|---|
| **Stockfish 19 (SFNNv16) + Shared Memory NNUE + <1ms TTFR** | **ISBOTLANGAN** | Benchmarklarda 1M+ NPS, `<1ms` birinchi kadr va 0% hallutsinatsiya tasdiqlandi. |
| **O‘zbek tilidagi bepul Game Review (Accuracy + Eval Graph + Lichess/Chess.com import)** | **ISBOTLANGAN (tuzatishlardan keyin kuchli)** | Chess.com’da oyiga \$10–\$17 turadigan funksiyaning o‘zbekcha muqobili. |
| **10ms lokal (Tas-IX) past ping** | **TAXMINIY (Hali deploy qilinmagan)** | Faqat localhostda `1–12ms` o‘lchandi; Toshkent DC’ga joylashtirilgach real mobil/ISP pingi o‘lchanishi kerak. |
| **"Kuchliroq dvigatel" (mijozning SF9 taxmini)** | **ISBOTLANGAN (SF19 vs SF17.1), SF9 MATCH NOT VERIFIED** | SF19 haqiqatan dunyodagi eng kuchli ochiq CPU dvigateli, ammo Lichess ham SF17/18/19 ishlatadi — faqat dvigatelning o‘zi bilan Lichessni yengib bo‘lmaydi! |

---

## 3. Professional Shaxmatchi va Murabbiy Uchun Yetishmayotgan Muhim Funksiyalar

1. **Non-destructive Variation Tree & PGN Annotatsiyalar (Majburiy):** Variantlarni sinab ko‘rish, sideline saqlash, NAG (`!`, `?`, `±`, `+=`), o‘ng tugma bilan strelka/katak bo‘yash, izohli PGN eksport.
2. **Bulutli Studiyalar (Studies) va Repertuar Quruvchi:** Ma’lumotlar bazasi + autentifikatsiya — murabbiy dars tayyorlab o‘quvchiga havola yubora olishi kerak.
3. **Haqiqiy Opening Explorer (Statistika + GM Partiyalar):** 56 ta statik ECO qatori o‘rniga har yurishda Oq/Durang/Qora foizi va mashhur partiyalar.
4. **Kuchli Bulutli Tahlil Rejimi (`go infinite`, Multi-Engine: Stockfish 19 + Lc0/Obsidian, `searchmoves`):** Professional mijozlar aynan yuqori CPU/GPU chuqurlik (depth 30+ / Lc0 GPU) uchun pul to‘laydi (Chessify modeli!).
5. **Xatolardan Shaxsiy Mashq ("Retry Your Mistakes") & Vaqt Boshqaruvi Tahlili:** Lichess/Chess.com partiyasidan soat ma’lumotlarini olib, qaysi lahzada vaqt yetishmovchiligida xato qilinganini ko‘rsatish va xatolarni taktik mashqqa aylantirish.
6. **Rus tili va Kirill o‘zbekcha qo‘llab-quvvatlash:** O‘zbekiston shaxmat murabbiylari va maktablari uchun tanqidiy muhim.

---

## 4. Xarajat va Raqobatbardoshlik Modeli
- **Gibrid Arxitektura (Eng aqlli tijoriy model):**
  - **Bepul qatlam (0 server CPU xarajati):** Klient brauzerida **Stockfish WASM** (depth 16–18) — serverga yuk tushirmaydi va offline PWA’da ham ishlaydi.
  - **Pullik Pro/Coach qatlam (Click/Payme, hamyonbop narx):** Toshkent serveridagi **ko‘p yadroli Stockfish 19 (8–16 thread, depth 30+) + Lc0 GPU + 7-piece lokal Syzygy + Cheksiz Bulutli Studiyalar + Murabbiy doskasi**.
- Bu model server xarajatini 90% qisqartiradi va mijoz aniq **nimaga pul to‘layotganini** (tezlik, chuqurlik, murabbiylik vositalari, o‘zbek/rus tili) darhol ko‘radi.
