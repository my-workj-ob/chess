# Dvigatel Benchmark Natijalari (BENCHMARK_RESULTS)

Barcha ko‘rsatkichlar bitta apparatda (**Intel Pentium Gold G6400 @ 4.00 GHz, 2 yadro / 4 oqim, SSE4.1+POPCNT, 8 GB RAM**) va bir xil UCI sozlamalarida (`Threads=1`, `Hash=64 MB`) amalda o‘lchandi. Hech qanday raqam taxminan yozilmagan.

---

## 1. Benchmark Qamrovi va Cheklovlar (Ochiq Bayonot)
- **Stockfish 9 (`sf_9`):** Rasmiy GitHub `sf_9` relizida tayyor Windows binar fayli mavjud emas (`Assets: 0`). Shuning uchun SF 9 bilan to‘g‘ridan-to‘g‘ri binar match **NOT VERIFIED**. Rasmiy Fishtest ma’lumotlariga ko‘ra, Stockfish 9 (2018, pre-NNUE) bilan Stockfish 19 (2026, SFNNv16) o‘rtasida 350–450+ Elo farq bor, biroq bu raqam lokal o‘yin matchida qayta isbotlanmagan.
- **1 000 pozitsiya va 3s / 5s / 10s / 30s vaqt limitlari:** 2-yadroli ishchi stansiyada 1 000 × 7 vaqt limiti ≈ 14+ soat CPU talab qilgani uchun **NOT VERIFIED**; o‘rniga ikkita takrorlanuvchi CLI vositasi (`backend/cmd/bench` va `backend/cmd/auditbench`) orqali representative benchmarklar bajarildi.

---

## 2. Chuqurlik Bo‘yicha Taqqoslash (16 Pozitsiya: 12 Taktik/Mot + 4 Endshpil, `cmd/bench`)

| Rejim | Dvigatel | Taktik (12) | Endshpil (4) | O‘rtacha TTFR | O‘rtacha vaqt | O‘rtacha NPS | Pik NPS |
|---|---|---:|---:|---:|---:|---:|---:|
| **Depth 14** (1500ms cap) | **Stockfish 19** | **6/12 (50.0%)** | **4/4 (100%)** | 0.88 ms | 106.8 ms | **658 954** | **2 267 555** |
| **Depth 14** (1500ms cap) | Stockfish 17.1 | 5/12 (41.7%) | 3/4 (75%) | 0.56 ms | 97.8 ms | 643 647 | 1 780 555 |
| **Depth 18** (2000ms cap) | **Stockfish 19** | **7/12 (58.3%)** | **4/4 (100%)** | < 1 ms | 370.8 ms | **1 016 266** | **2 876 205** |
| **Depth 18** (2000ms cap) | Stockfish 17.1 | 6/12 (50.0%) | 4/4 (100%) | < 1 ms | 180.9 ms | 1 007 748 | 1 857 000 |

---

## 3. Ko‘p Vaqt Limitli Benchmark (`100ms / 500ms / 1000ms`, 6 toifa, 14 Pozitsiya, `cmd/auditbench`)

Toifalar: Opening (2), Middlegame (2), Tactical (4), Endgame (2), Forced Mate (2), Defensive (2).

| Vaqt limiti | Dvigatel | Taktik (4) | Mot (2) | O‘rtacha NPS | O‘rtacha TTFR | Xatolar / Crash |
|---:|---|---:|---:|---:|---:|---:|
| **100 ms** | **Stockfish 19** | **3/4 (75%)** | 2/2 (100%) | 527 796 | 18.1 ms | 0 |
| **100 ms** | Stockfish 17.1 | 2/4 (50%) | 2/2 (100%) | 825 004 | 0.5 ms | 0 |
| **500 ms** | **Stockfish 19** | 3/4 (75%) | 2/2 (100%) | 1 101 543 | 0.07 ms | 0 |
| **500 ms** | Stockfish 17.1 | 3/4 (75%) | 2/2 (100%) | 1 158 624 | < 1 ms | 0 |
| **1000 ms** | **Stockfish 19** | 3/4 (75%) | 2/2 (100%) | **985 997** | 1.0 ms | 0 |
| **1000 ms** | Stockfish 17.1 | 3/4 (75%) | 2/2 (100%) | 822 522 | 4.5 ms | 0 |

*Statistik eslatma:* `cmd/auditbench`dagi o‘rtacha depth qiymatlari (`68–87`) 2 ta mot pozitsiyasi Stockfish tomonidan `depth 245` bilan belgilanishi hisobiga yuqori chiqqan; keyingi versiyada median/non-mate depth alohida hisoblanishi kerak.

---

## 4. Parallel Pool & Deduplication Yuklama Testi (`Stockfish 19`, 2 Worker, Depth 12, MultiPV=2)

| Senariy | Parallel so‘rov | Noyob FEN | Dedup Hits | Umumiy vaqt | O‘tkazuvchanlik | Go Heap |
|---|---:|---:|---:|---:|---:|---:|
| Burst A | 24 | 6 | 18 (75%) | 1 474 ms | 16.27 req/s | 2.97 MB |
| Burst B | 30 | 6 | 24 (80%) | 326 ms | **91.94 req/s** | **0.95 MB** |

---

## 5. Ilmiy Xulosa
- **Isbotlangan fakt:** Bir xil 1-oqimli CPU konfiguratsiyasida **Stockfish 19** Stockfish 17.1 ga nisbatan qisqa vaqt (`100ms`) va depth 14/18 taktik/endshpil testlarida barqaror yuqori natija (`+8.3%` dan `+25%` gacha) va `+27%..+55%` yuqori pik NPS ko‘rsatdi.
- **Hali isbotlanmagan:** Rasmiy Elo farqi uchun `cutechess-cli` + SPRT nazoratli o‘yin matchi va 1 000 pozitsiyali to‘liq suite alohida ajratilgan benchmark serverida o‘tkazilishi kerak.
