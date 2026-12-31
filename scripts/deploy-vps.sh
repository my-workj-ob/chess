#!/usr/bin/env bash
set -euo pipefail

if ! command -v docker >/dev/null 2>&1; then
  echo "Installing Docker..."
  curl -fsSL https://get.docker.com | sh
fi

if [ ! -f ".env" ]; then
  cp .env.prod.example .env
  echo "Created .env from .env.prod.example."
  echo "Please fill DATABASE_URL and TELEGRAM_BOT_TOKEN in .env, then re-run: ./scripts/deploy-vps.sh"
  exit 1
fi

echo "Building and starting MiraChess production stack..."
docker compose -f docker-compose.prod.yml up -d --build --remove-orphans

echo "Waiting for backend health check..."
for i in $(seq 1 30); do
  if docker compose -f docker-compose.prod.yml exec -T backend wget -qO- http://127.0.0.1:8080/api/v1/health >/dev/null 2>&1; then
    echo "MiraChess is LIVE!"
    docker compose -f docker-compose.prod.yml ps
    exit 0
  fi
  sleep 2
done

echo "Backend did not respond in time. Check logs with: docker compose -f docker-compose.prod.yml logs -f backend"
exit 1
