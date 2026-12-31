# Chess Engine Research & Hardware Evaluation

## 1. Host Hardware Profile (Measured Baseline)

| Resource | Specification | Engineering Impact |
|---|---|---|
| CPU | Intel Pentium Gold G6400 @ 4.00 GHz (2 physical cores / 4 logical threads, Comet Lake) | Supports SSE4.1, SSE4.2, POPCNT; lacks AVX2/AVX-512. Requires SSE4.1-POPCNT or Universal runtime-dispatch binary. |
| Memory | 8.0 GB DDR4 (7.42 GiB usable) | Supports 2–4 concurrent engine workers with 32–64 MB hash each + shared-memory NNUE weights. |
| GPU | Intel UHD Graphics 610 (1 GB integrated, no CUDA/TensorRT) | Disqualifies GPU-dependent MCTS neural engines (Lc0) on CPU-only infrastructure. |
| OS | Windows x86-64 | Native UCI process execution over stdio pipes with explicit process-tree cleanup. |

## 2. Modern Engine Comparison (2026 Landscape)

| Engine | Latest Release | Architecture | Primary Hardware | License | Notes |
|---|---|---|---|---|---|
| **Stockfish** | **19 (Sep 2026)** | Alpha-Beta + SFNNv16 NNUE (QAT, pawn-pair features, shared-memory weights) | Multi-core CPU (auto-dispatched SIMD) | **GPL-3.0** | Strongest open-source CPU engine globally (+44 Elo over SF 18, +90 Elo over SF 17, +350–450+ Elo over pre-NNUE Stockfish 9). |
| **Stockfish 17.1** | 17.1 (Mar 2025) | Alpha-Beta + dual-net NNUE | Multi-core CPU | **GPL-3.0** | Strong baseline for empirical regression/upgrade benchmarking against SF 19. |
| **Stockfish 9** | 9 (Feb 2018) | Alpha-Beta + classical hand-crafted evaluation (pre-NNUE) | CPU | **GPL-3.0** | Legacy baseline referenced by prospective client. Pre-NNUE architecture is centuries behind in positional and tactical understanding. |
| **Leela Chess Zero (Lc0)** | 0.31+ | Pure deep neural network + MCTS | High-end NVIDIA GPU (CUDA/TensorRT) | **GPL-3.0** | Prohibitive GPU infrastructure cost for multi-tenant SaaS; CPU-only BLAS mode yields very low NPS. Ideal only as an optional future GPU tier. |
| **Obsidian** | 14–16+ | Alpha-Beta + Lc0-trained NNUE | Multi-core CPU | **GPL-3.0** | Top-5 CPU engine with strong human-like positional style; viable future secondary engine plugin via our UCI Engine Adapter. |
| **Berserk** | 13+ | Alpha-Beta + custom NNUE (C) | Multi-core CPU | **GPL-3.0** | Fast, aggressive CPU engine; also trivially pluggable via UCI interface. |

## 3. Licensing & Legal Architecture Compliance

- Stockfish, Lc0, Obsidian, and Berserk are licensed under **GNU GPLv3** (not AGPLv3).
- Under GPLv3:
  - Executing unmodified Stockfish as an **independent OS process over standard UCI stdin/stdout pipes** in a server-side web platform (SaaS) does **not** trigger copyleft source disclosure of our proprietary Go backend or Next.js frontend.
  - If we ever distribute a desktop bundle or embed a compiled GPLv3 WASM binary inside client-side distribution, GPLv3 source/license notice obligations apply to that distributed component.
  - Keeping Stockfish 19 strictly isolated behind an out-of-process UCI adapter maintains clean legal boundaries and enables commercial SaaS monetization without license risk.
- **Syzygy Endgame Tablebases**:
  - Local 3–5/6-piece Syzygy files can be configured directly via `CHESSUZ_SYZYGY_PATH` (passed to UCI `SyzygyPath`) for zero-latency offline perfection.
  - For 6–7 piece lookups without multi-terabyte local storage, the Lichess Syzygy API (`https://tablebase.lichess.ovh/standard`) is integrated with strict compliance to Lichess rate-limit guidelines: serialized single-concurrency queue, singleflight request deduplication, aggressive LRU caching, and 60-second backoff on HTTP `429`.

## 4. Selected Engine Decision

**Primary Engine: Stockfish 19 (`stockfish-windows-x86-64-universal.exe`)**

Justification grounded in measurements and constraints:
1. **Peak Playing Strength & Tactical Accuracy**: Highest verified Elo on CPU hardware, SFNNv16 NNUE with Quantization-Aware Training and pawn-pair features.
2. **Shared Memory NNUE (`Network replica 1: Shared memory`)**: Multiple concurrent worker processes share the 109 MiB neural network weights in physical RAM rather than duplicating memory per worker.
3. **Runtime ISA Dispatch**: The universal binary automatically uses optimal SSE4.1/POPCNT on the Pentium Gold G6400 and scales automatically to AVX2/AVX-512 on production servers without recompilation.
4. **UCI_ShowWDL Support**: Exposes calibrated Win/Draw/Loss probabilities directly from Stockfish's internal model, enabling statistically accurate move classification (Expected Points Loss) instead of brittle raw centipawn cutoffs.
5. **Extensible Multi-Engine Adapter**: Because the backend interacts exclusively through an abstract `Engine` interface (`internal/engine`), Obsidian, Berserk, or GPU-backed Lc0 workers can be registered later with zero changes to analysis, caching, or UI layers.
