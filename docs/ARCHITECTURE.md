# ChessUz Analysis Platform — System Architecture (Post-Hardening v2)

## 1. Architectural Principles

- **Modular Monolith (Balanced Enterprise Design)**: Single Go 1.27 backend binary with strict internal package boundaries (`chess`, `engine`, `tablebase`, `analysis`, `api`, `metrics`) paired with a Next.js 15 App Router PWA frontend.
- **Strict Separation of Concerns**:
  - `internal/chess`: Pure chess domain logic — strict FIDE legality validation (king count, rank 1/8 pawns, opponent-in-check rejection), FIDE 75-move / fivefold automatic draw vs 50-move / threefold claimable draw differentiation, halfmove-aware cache keys (`halfmove >= 50`), expanded ECO catalog, and deterministic tactical motif detector (`Royal Skewer`, `Absolute Pin`, `Pin`, `Skewer`, `Discovered Attack`, `Fork`, `SEE-verified Sacrifice`, `Undefended Piece`, `Passed Pawn`, `Castling`, `Promotion`, `Check`, `Checkmate`).
  - `internal/engine`: Abstract UCI engine contract supporting `StartFEN + MovesUCI` repetition history, `ucinewgame` isolation, `go nodes` + `go depth` + `go movetime`, dynamic `UCI_ShowWDL` handshake detection, `done`-signaled non-blocking `pumpStdout`, bounded `stderr` logging, and background exponential-backoff worker supervisor pool with `WaitGroup` shutdown and `/health` `503` degradation reporting.
  - `internal/tablebase`: True `container/list` LRU + 6h TTL Syzygy 7-piece client with detached timeout context (zero singleflight context poisoning), disabled redirects, `io.LimitReader`, single-concurrency semaphore, 429 cooldown, and White-normalized verdict (`whiteCategory`).
  - `internal/analysis`: Core intelligence orchestrator:
    - Engine-config-aware & MultiPV-superset LRU+TTL cache using `minLineDepth` and short-mate guard.
    - Atomic in-flight deduplication with immediate cancel cleanup and per-subscriber deep cloning.
    - Single-final-frame streaming with unified in-service move classification (verified `PreviousFEN + LastMoveUCI == FEN`, matched depth comparison).
    - Full-game PGN reviewer with dedicated concurrency semaphore reserving live interactive workers, fail-fast error handling, volatility-weighted accuracy (excluding book and forced single moves), and ACPL calculation.
    - Syzygy reconciliation with Stockfish evaluation and non-contradictory engine-grounded UZ/EN explanations.
  - `internal/api`: Strict `url.Parse` CORS & WebSocket `OriginPatterns` enforcement, bounded LRU rate limiter honoring `X-Forwarded-For` only from configured `TrustedProxies`, per-IP & global WS connection caps, generation-guarded WS frames, SSRF-hardened Lichess/Chess.com importer with `io.LimitReader`, HTTP body read deadlines, CSP/Permissions-Policy headers, and sanitized client errors.
  - `internal/metrics`: Lock-free atomic telemetry with 5-second cached `runtime.ReadMemStats` snapshots (eliminating STW GC DoS).
  - `web/`: Minimalist dark studio Next.js 15 PWA with centralized CSS tokens (WCAG 2.1 AA >= 6.7:1 muted text contrast), non-destructive variation tree exploration, mobile-first navigation below the board with >= 40–44px touch targets, touch pointer drag-and-drop, accessible dialogs (`role="dialog"`, `Escape`, slider labels), and static-only bounded Service Worker caching.
