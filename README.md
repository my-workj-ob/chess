# ChessUz — Professional Chess Analysis Platform

High-precision, real-time chess analysis workbench powered by **Stockfish 19 (SFNNv16 NNUE)**, a modular **Go 1.27** concurrent engine backend, and a minimalist **Next.js 15 PWA** frontend.

## Documentation

- [System Architecture](docs/ARCHITECTURE.md)
- [Engine Research & Hardware Evaluation](docs/ENGINE_RESEARCH.md)
- [Measured Engine & Concurrency Benchmarks](docs/BENCHMARKS.md)
- [REST & WebSocket API Reference](docs/API.md)

## Quick Start

### 1. Backend (Go + Stockfish 19)

```powershell
cd backend
.\bin\server.exe
```

Defaults to `http://127.0.0.1:8080` and automatically detects `engines/sf19/stockfish/stockfish-windows-x86-64-universal.exe`. Configure via environment variables:

- `CHESSUZ_LISTEN_ADDR` (default `:8080`)
- `CHESSUZ_ENGINE_PATH`
- `CHESSUZ_ENGINE_WORKERS` (default `2`)
- `CHESSUZ_ENGINE_THREADS` (default `1`)
- `CHESSUZ_ENGINE_HASH_MB` (default `64`)
- `CHESSUZ_SYZYGY_PATH` (optional local Syzygy folder)

### 2. Frontend (Next.js PWA)

```powershell
cd web
npm run start
```

Opens on `http://127.0.0.1:3000`.

### 3. Reproducible Engine & Concurrency Benchmarks

```powershell
.\backend\bin\bench.exe -depth 18 -threads 1 -hash 64 -movetime 2000 -concurrent 30
```
