# ChessUz Telegram Bot & Mini App (PWA) Integration

## 1. Unified Single-Origin Gateway

To run seamlessly inside Telegram Mini App WebViews (iOS, Android, Desktop, Telegram Web) without mixed-content or cross-origin WebSocket blocks, the Go server (`127.0.0.1:8080`) acts as a unified single-origin gateway:

- `/api/v1/*` and `/ws/analyze` — served directly by Go (native `wss://` on HTTPS).
- `/*` (Next.js PWA shell, `/_next/static/*`, `/manifest.json`, `/sw.js`, `/icons/*`) — reverse-proxied to `CHESSUZ_FRONTEND_URL` (`http://127.0.0.1:3000`) with `Content-Security-Policy: frame-ancestors 'self' https://web.telegram.org https://*.telegram.org`.
- Frontend (`web/src/lib/api.ts`) automatically switches to same-origin `/api/v1/*` and `wss://<host>/ws/analyze` whenever accessed through the gateway or HTTPS tunnel.

## 2. Environment Variables (`.env`)

- `TELEGRAM_BOT_TOKEN` — Bot token from `@BotFather` (never logged or exposed).
- `TELEGRAM_WEBAPP_URL` — Public HTTPS URL for the Telegram Mini App (automatically configures Telegram's native Menu Button via `setChatMenuButton`, the `/start` & `/app` WebApp launcher, and FEN deep-link buttons on `/analyze`).
- `CHESSUZ_FRONTEND_URL` — Upstream Next.js PWA URL (default `http://127.0.0.1:3000`).

## 3. Deep-Link FEN & Mini App Authentication

- Clicking **"Doskada ochish (Stockfish 19)"** on any `/analyze` bot message opens `TELEGRAM_WEBAPP_URL/?fen=<FEN>` inside Telegram and loads that exact position directly onto the interactive board.
- `TelegramBridge.tsx` calls `window.Telegram.WebApp.ready()`, `expand()`, applies dark studio colors, and verifies `initData` via `POST /api/v1/telegram/auth` (HMAC-SHA256).
