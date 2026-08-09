# Bille — production deployment

Docker Compose stack for a small Ubuntu VM (works on any Ubuntu 24.04 host —
Oracle Free Tier Ampere A1, a $5 droplet, whatever). Portable, nothing
cloud-specific.

Services: `db` (Postgres 17), `redis` (Redis 7), `app` (the Next.js app,
built from the root `Dockerfile`), `migrate` (one-off migration runner,
built from the same Dockerfile's earlier `build` stage — see below), `caddy`
(reverse proxy + automatic HTTPS via Let's Encrypt). A `worker` service is
stubbed out but commented out — see the comment block in
`docker-compose.prod.yml`, it isn't wired up yet.

All commands below run from the **repo root**, not from `deploy/`.

## Prerequisites

- Docker Engine + the Compose plugin on the VM.
- A domain name with an A/AAAA record already pointing at the VM's public
  IP. Caddy cannot obtain a certificate until DNS resolves — see
  "If HTTPS fails to issue" below for what to do before DNS is ready.
- Ports 80 and 443 open on the VM's firewall / cloud security list.

## First-time setup

1. Copy the two env templates and fill in real values:

   ```bash
   cp deploy/.env.production.example deploy/.env.production
   cp deploy/postgres/postgres.env.example deploy/postgres/postgres.env
   ```

   Edit `deploy/.env.production`:
   - `DATABASE_URL` — replace `REPLACE_ME_USER` / `REPLACE_ME_PASSWORD` with
     a real username and a strong generated password.
   - `APP_URL` — `https://` + your real domain, no trailing slash.
   - `SITE_DOMAIN` — the bare domain (no scheme), same domain as `APP_URL`.
   - `ACME_EMAIL` (optional) — an email for Let's Encrypt expiry notices.

   Edit `deploy/postgres/postgres.env`:
   - `POSTGRES_USER` / `POSTGRES_PASSWORD` — **must exactly match** the
     user/password you just put in `DATABASE_URL` above. `POSTGRES_DB` is
     already correct (`bille`) — leave it as-is.

   Both files are git-ignored. Never commit them.

2. Build and start everything:

   ```bash
   docker compose -f deploy/docker-compose.prod.yml up -d --build
   ```

   First run downloads the Postgres/Redis/Caddy images and builds the app
   image (which runs `pnpm install`, including Puppeteer's own Chromium
   download, so expect the first build to take a few minutes).

3. Run migrations (the schema doesn't exist until you do this). This uses the
   `migrate` service, not `app` — the runtime `app` image is a pruned
   standalone build with no `drizzle-kit` and no working `pnpm`; `migrate`
   targets the full `build` stage instead, which has both:

   ```bash
   docker compose -f deploy/docker-compose.prod.yml --profile tools run --rm migrate
   ```

   Never run `db:push` or `db:seed` against production — `db:push` skips
   migration history and `db:seed` creates a well-known test login
   (`owner@bille.test` / `password123`). Both are dev-only.

4. Check the app is up:

   ```bash
   docker compose -f deploy/docker-compose.prod.yml ps
   curl -I https://your-domain
   ```

## Everyday commands

Running migrations after a deploy that adds new ones:

```bash
docker compose -f deploy/docker-compose.prod.yml --profile tools run --rm migrate
```

Viewing logs (all services, follow):

```bash
docker compose -f deploy/docker-compose.prod.yml logs -f
```

Viewing logs for one service:

```bash
docker compose -f deploy/docker-compose.prod.yml logs -f app
```

Restarting a single service (e.g. after editing `deploy/Caddyfile` or
`deploy/.env.production`):

```bash
docker compose -f deploy/docker-compose.prod.yml restart caddy
```

Pulling a new app build and rolling it out (existing containers, volumes,
and the database are untouched):

```bash
git pull
docker compose -f deploy/docker-compose.prod.yml up -d --build app
```

Stopping everything (containers and network only — named volumes, and
therefore your data, survive):

```bash
docker compose -f deploy/docker-compose.prod.yml down
```

## If HTTPS fails to issue

Tail Caddy's log — this is where ACME (Let's Encrypt) errors show up, most
commonly "DNS doesn't resolve to this server yet" or a rate limit:

```bash
docker compose -f deploy/docker-compose.prod.yml logs -f caddy
```

If DNS isn't pointed at the VM yet and you just want to confirm the app
itself works before certificates are possible, temporarily swap the two
domain blocks at the top of `deploy/Caddyfile` for the plain-HTTP or
self-signed fallback documented in the comment block at the bottom of that
file, then:

```bash
docker compose -f deploy/docker-compose.prod.yml restart caddy
```

Note that login will not work over plain HTTP even in that fallback mode —
the session cookie requires HTTPS in production (see `docs/deployment.md`).
Switch back to the real `{$SITE_DOMAIN}` block and restart Caddy once DNS
resolves.

## Data safety

Everything that matters survives `docker compose down` and container
recreation because it lives in named volumes, not inside a container:

- `postgres_data` — the database.
- `redis_data` — the BullMQ job queue (AOF-persisted).
- `app_uploads` — uploaded logos/brand assets (mounted at `/app/uploads` in
  the `app` container — see `src/lib/brand/storage.ts`).
- `caddy_data` — Let's Encrypt certificates and account keys. Losing this
  forces re-issuance (rate-limited by Let's Encrypt), so don't delete it
  casually.

`docker compose down -v` deletes all of the above. Don't run it on a
production host.
