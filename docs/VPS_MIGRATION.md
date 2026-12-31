# MiraChess — Yangi VPS Serverga 5 Daqiqada Ko‘chirish Qo‘llanmasi

Ushbu qo‘llanma yordamida **Vercel + Render** dan istalgan **Ubuntu/Debian VPS** serverga (Hetzner, Contabo, DigitalOcean yoki O‘zbekiston VPS) 5 daqiqada, barcha ma’lumotlarni saqlagan holda ko‘chib o‘tishingiz mumkin.

## 1. Tavsiya etilgan VPS resurslari
- **Boshlang‘ich (500–1 000 foydalanuvchi):** 2–4 vCPU, 4–8 GB RAM, 40 GB SSD
- **O‘rta yuklama (2 000–5 000 foydalanuvchi):** 8 vCPU, 16 GB RAM, 80 GB NVMe

## 2. Serverga kirish va loyihani yuklash
```bash
ssh root@<YANGI_SERVER_IP>
git clone https://github.com/my-workj-ob/chess.git mirachess
cd mirachess
cp .env.prod.example .env
nano .env
```

`.env` ichida quyidagilarni to‘ldiring:
- `DOMAIN=mirachess.online`
- `DATABASE_URL=` — hozirgi Neon PostgreSQL manzilingiz (hech qanday ma’lumot yo‘qolmaydi!)
- `TELEGRAM_BOT_TOKEN=` — `@mirachess_bot` tokeni (muhim: yangi serverni yoqishdan oldin eski Render servisini to‘xtating, shunda bot polling to‘qnashmaydi)
- `CHESSUZ_ENGINE_WORKERS=` — VPS CPU yadrolari soniga qarab (masalan 4 vCPU uchun `4`)
- Ixtiyoriy: `CLOUDFLARE_TURNSTILE_SECRET` va `NEXT_PUBLIC_TURNSTILE_SITE_KEY`

## 3. 1 buyruq bilan ishga tushirish
```bash
chmod +x scripts/deploy-vps.sh
./scripts/deploy-vps.sh
```
Skript avtomatik:
1. Docker o‘rnatadi (agar yo‘q bo‘lsa).
2. Go + Stockfish 19 backend, Next.js standalone frontend va Caddy (avtomatik HTTPS) konteynerlarini yig‘ib ishga tushiradi.
3. Public productionda `/admin` va `/api/v1/admin/*` avtomatik **`HTTP 404`** bo‘lib yopiq qoladi.

## 4. Domen (Cloudflare DNS) ni yangi IP ga ulash
Cloudflare → `mirachess.online` → **DNS → Records**:
- `A` record: `mirachess.online` → `<YANGI_SERVER_IP>` (Proxied)
- `A` record (yoki `CNAME`): `www` → `mirachess.online` (Proxied)
- SSL/TLS rejimini **Full (strict)** qiling — Caddy avtomatik SSL sertifikat oladi.

## 5. Kelajakda yangilash (Update)
Har safar GitHub `main` ga yangi kod push qilganingizda:
```bash
cd ~/mirachess
git pull origin main
./scripts/deploy-vps.sh
```

## 6. Agar Neon’dan lokal PostgreSQL ga ham ko‘chmoqchi bo‘lsangiz
1. Neon bazasidan backup oling:
   ```bash
   pg_dump "$OLD_NEON_DATABASE_URL" > mirachess_backup.sql
   ```
2. Lokal PostgreSQL bilan stack’ni ishga tushiring:
   ```bash
   docker compose -f docker-compose.prod.yml --profile localdb up -d
   ```
3. Backup’ni yuklang:
   ```bash
   docker compose -f docker-compose.prod.yml exec -T postgres psql -U mirachess -d mirachess < mirachess_backup.sql
   ```
4. `.env` dagi `DATABASE_URL` ni `postgresql://mirachess:<parol>@postgres:5432/mirachess?sslmode=disable` ga o‘zgartiring va `./scripts/deploy-vps.sh` ni qayta ishga tushiring.
