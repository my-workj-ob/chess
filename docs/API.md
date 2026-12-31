# ChessUz Analysis API & WebSocket Specification

## Base URL
- Local development: `http://127.0.0.1:8080`
- WebSocket endpoint: `ws://127.0.0.1:8080/ws/analyze`

## REST Endpoints

### `GET /api/v1/health`
Returns server health, active engine identity, pool readiness, and Syzygy tablebase configuration.

### `GET /api/v1/metrics`
Returns live runtime telemetry:
- `requestsTotal`, `activeAnalyses`, `cacheHits`, `cacheMisses`, `dedupHits`
- `avgFirstFrameMs`, `avgCompletionMs`, `peakNps`
- `poolSize`, `poolBusy`, `engineRestarts`
- `memoryAllocBytes`, `goroutines`

### `POST /api/v1/analyze`
Synchronous snapshot analysis for a single FEN position (or optional `lastMoveUci` + `previousFen` for move classification & explanation).

Request body:
```json
{
  "fen": "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1",
  "depth": 18,
  "multiPv": 3,
  "moveTimeMs": 1500,
  "lang": "uz"
}
```

### `POST /api/v1/review`
Full PGN game review across the parallel engine worker pool. Returns per-ply evaluations, win probabilities, move classifications, tactical motifs, explanations, ECO opening, phase breakdown, critical moments, and White/Black accuracy percentages.

Request body:
```json
{
  "pgn": "1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 ...",
  "depth": 14,
  "multiPv": 2,
  "lang": "uz"
}
```

### `GET /api/v1/import/lichess?username=<name>&max=10`
Fetches recent public games from Lichess in normalized JSON format ready for instant game review.

### `GET /api/v1/import/chesscom?username=<name>&max=10`
Fetches recent public games from Chess.com in normalized JSON format ready for instant game review.

## WebSocket Streaming Protocol (`/ws/analyze`)

Client -> Server messages:
```json
{
  "type": "analyze",
  "requestId": "req-1",
  "fen": "...",
  "previousFen": "...",
  "lastMoveUci": "e2e4",
  "depth": 20,
  "multiPv": 3,
  "lang": "uz"
}
```
```json
{
  "type": "stop",
  "requestId": "req-1"
}
```
```json
{
  "type": "ping",
  "clientTimeMs": 1735550000000
}
```

Server -> Client messages:
- `type: "frame"` — progressive depth snapshot (`depth`, `selDepth`, `nodes`, `nps`, `timeMs`, `lines[]`, `wdl`, `phase`, `opening`, `tablebase`, `motifs`, `classification`, `explanation`, `cached`, `deduplicated`, `final`).
- `type: "pong"` — echoes `clientTimeMs` + `serverTimeMs` for real-time round-trip latency measurement.
- `type: "error"` — structured validation or engine error.
