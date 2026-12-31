FROM golang:bookworm AS builder
ENV GOTOOLCHAIN=auto
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o /chessuz-server ./cmd/server

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates stockfish && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=builder /chessuz-server /usr/local/bin/chessuz-server
ENV CHESSUZ_ENGINE_PATH=/usr/games/stockfish
ENV CHESSUZ_ENGINE_WORKERS=1
ENV CHESSUZ_ENGINE_THREADS=1
ENV CHESSUZ_ENGINE_HASH_MB=32
ENV CHESSUZ_CACHE_CAPACITY=4096
ENV CHESSUZ_DEFAULT_DEPTH=14
ENV CHESSUZ_DEFAULT_MULTIPV=2
ENV CHESSUZ_DEFAULT_MOVETIME_MS=1200
ENV CHESSUZ_REVIEW_DEPTH=10
ENV CHESSUZ_REVIEW_MULTIPV=1
ENV CHESSUZ_REVIEW_MOVETIME_MS=140
ENV CHESSUZ_MAX_CONCURRENT_REVIEWS=1
ENV CHESSUZ_KEEPALIVE_INTERVAL_SEC=600
ENV CHESSUZ_FRONTEND_URL=none
EXPOSE 10000
CMD ["/usr/local/bin/chessuz-server"]
