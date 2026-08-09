# Deploying Bille to production

A first-time, top-to-bottom runbook for putting Bille on a small Ubuntu VM
behind real HTTPS. Written against a free-tier Oracle Cloud instance, but
nothing here is Oracle-specific — any Ubuntu 24.04 VM with a public IP works.

Files this runbook refers to, all under this repo:

| File | Purpose |
|---|---|
| `Dockerfile` | Multi-stage build producing the `app` image (Next.js + Puppeteer's Chromium) |
| `.dockerignore` | Keeps `node_modules`, `.next`, `uploads/`, etc. out of the build context |
| `deploy/docker-compose.prod.yml` | The production stack: `app`, `db` (Postgres), `redis`, `caddy`, a one-off `migrate` runner, and a placeholder `worker` |
| `deploy/Caddyfile` | Reverse proxy + automatic HTTPS config, read by the `caddy` service |
| `deploy/.env.production.example` | Template for the real `.env.production` you create on the VM |
| `deploy/postgres/postgres.env.example` | Template for the real `deploy/postgres/postgres.env` (Postgres init credentials, must match `DATABASE_URL`) |
| `deploy/first-deploy.sh` | One-time host setup only: installs Docker if missing, creates data directories, copies the env template. Does not build, migrate, or start anything |
| `deploy/deploy.sh` | Repeatable script for every deploy after the first: pulls, builds, migrates, (re)starts the stack |
| `.github/workflows/ci.yml` | Lint/typecheck/unit+integration tests on push/PR (does not build the Docker image) |

At the time this runbook was written, `Dockerfile`, `deploy/docker-compose.prod.yml`,
`deploy/deploy.sh`, `deploy/first-deploy.sh`, and `.github/workflows/ci.yml` were
being produced alongside it — if a step below doesn't match what actually
landed in one of those files, trust the file and treat this doc as needing a
quick sync-up edit, not the other way round.

---

## 1. Provision a free VM

**Sign up.** Create an Oracle Cloud account at oracle.com/cloud/free. Oracle
requires a valid card for identity verification during signup, even though
the Always Free tier itself is never billed — you're only charged if you
explicitly upgrade the account or provision paid resources. Keep an eye on
this distinction; it trips people up.

**Create the instance.**
1. Compute → Instances → Create Instance.
2. Image: **Ubuntu 24.04** (the "canonical" official image, aarch64 build).
3. Shape: **Ampere A1 (VM.Standard.A1.Flex)** — under the Always Free tier you
   get up to 4 OCPUs / 24GB RAM total across A1 instances, free. A single
   instance with 2 OCPU / 12GB is comfortably more than this stack needs; even
   1 OCPU / 6GB is fine for a single-tenant deployment.
4. Add your SSH public key (generate one locally with `ssh-keygen` if you
   don't have one) — Oracle images are key-only, no password SSH.
5. **If A1 capacity is unavailable** ("Out of host capacity" is a known,
   common message for the free Ampere shape in busy regions): retry in a
   different region, or fall back to the other Always Free shape — **2x
   AMD-based VM.Standard.E2.1.Micro** (1 OCPU / 1GB RAM each). A single E2.1.Micro
   is tight for this stack (Puppeteer's Chromium alone can use several hundred
   MB per render) — see the swap-file note at the end of this section if you
   land there.

**Open the network.** In the VM's attached VCN, edit the **security list**
(or NSG) for the subnet and add stateful ingress rules:
- TCP **22** (SSH) — restrict the source CIDR to your own IP if you can; `0.0.0.0/0` if your IP is dynamic and you accept the risk.
- TCP **80** (HTTP — needed for Let's Encrypt's ACME challenge, and for Caddy to redirect to HTTPS)
- TCP **443** (HTTPS)

Do **not** open any other port here — Postgres and Redis are never reachable
from outside the VM regardless of this security list, because the compose
stack never publishes their ports to the host at all (see §3).

**Host-level firewall gotcha.** Oracle's Ubuntu images typically also ship
with host-level `iptables` rules (via `netfilter-persistent`) that drop
inbound traffic beyond SSH by default — *in addition to* the cloud security
list above. If 80/443 are open in the security list but pages still don't
load once Caddy is up, check `sudo iptables -L INPUT -n --line-numbers` on
the VM and either add `ACCEPT` rules for 80/443 or install and configure
`ufw` and disable the pre-existing rules. This is a genuinely common trap on
first Oracle deploys — don't assume the security list alone is sufficient.

**Low-RAM shapes: add swap.** If you're on a 1GB shape (or just want a safety
net), add a swap file before starting the stack — Puppeteer under memory
pressure is much better off swapping than getting OOM-killed mid-render:

```bash
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

---

## 2. Point a domain at the VM

Caddy's automatic HTTPS (`deploy/Caddyfile`) needs a real domain to request a
Let's Encrypt certificate for — it can't get a certificate for a bare IP.

1. In your domain registrar / DNS provider, create an **A record** for the
   hostname you'll use (e.g. `invoices.example.com`) pointing at the VM's
   **public IP**.
2. Wait for it to propagate (`dig +short invoices.example.com` from your own
   machine should return the VM's IP — usually minutes, occasionally longer).

You *can* smoke-test the app on the bare IP over plain HTTP before DNS is
ready — `deploy/Caddyfile` documents a temporary `:80 { reverse_proxy app:3000 }`
block for exactly this. But don't mistake that for a working deployment:
`src/lib/auth/session.ts` sets the session cookie's `secure` flag automatically
whenever `NODE_ENV=production`, and browsers silently refuse to store or send
a `secure` cookie over plain HTTP. Over bare HTTP you can load the login page,
but submitting the login form will appear to do nothing — no cookie, no
session, no redirect. Real HTTPS (i.e. DNS pointed at the VM and Caddy's
normal `{$SITE_DOMAIN}` block active) is not optional for anything past a
visual smoke test.

---

## 3. First deploy

On the VM:

```bash
# Install git if it isn't already there
sudo apt-get update && sudo apt-get install -y git

# Clone the repo
git clone <your-repo-url> bille
cd bille

# Create your real production env file from the template
cp deploy/.env.production.example deploy/.env.production
nano deploy/.env.production   # or vim/your editor of choice
```

Fill in `deploy/.env.production`:

| Variable | What to put |
|---|---|
| `DATABASE_URL` | `postgresql://<pick-a-user>:<pick-a-strong-password>@db:5432/bille` — the host is `db`, the compose service name, not `localhost`; invent the user/password yourself, they're created fresh in the `db` container's own volume |
| `REDIS_URL` | `redis://redis:6379` — no auth needed, Redis is only reachable inside the compose network |
| `APP_URL` | `https://<your-real-domain>` — must match `SITE_DOMAIN` below |
| `NODE_ENV` | `production` |
| `SITE_DOMAIN` | Your bare domain, no scheme, e.g. `invoices.example.com` — read by `deploy/Caddyfile`, not by the app |
| `ACME_EMAIL` | Optional. Only set this if you also uncomment the matching block in `deploy/Caddyfile` to receive Let's Encrypt expiry notices; leave both alone otherwise |

No SMTP, payment-provider, or Xero credentials go in this file — those are
entered later through the app's own Settings UI once you're logged in, and
are stored in the database, not the environment. Don't invent env vars for
them; `src/env.ts` doesn't look for them and won't read them.

Then run the one-time setup:

```bash
./deploy/first-deploy.sh
```

This only handles host-level setup — it does **not** build or start
anything: it installs Docker Engine and the Compose plugin if they're not
already on the VM, adds your user to the `docker` group, creates the host
directories the `uploads` and Caddy volumes need, and copies
`deploy/.env.production.example` to `deploy/.env.production` (only if that
file doesn't already exist) as a reminder to fill it in. Building the image,
running migrations, and starting the stack is `deploy/deploy.sh`'s job — run
it next, once `deploy/.env.production` (and `deploy/postgres/postgres.env`,
see the table above) are filled in:

```bash
./deploy/deploy.sh
```

`deploy.sh` builds the `app` image (which runs `pnpm install` inside the
build — including Puppeteer's own postinstall step that downloads its
bundled Chromium, exactly as it does in local dev), runs
`pnpm run db:migrate` against the fresh database via the dedicated
`migrate` one-off service (see `deploy/docker-compose.prod.yml` — this is
deliberately not `docker compose ... exec app ...`: the `app` image is a
pruned Next.js standalone build with neither `drizzle-kit` nor a working
`pnpm`; `migrate` targets the Dockerfile's earlier `build` stage, which has
both), then starts `db`, `redis`, `app`, and `caddy`. Always apply
migrations this way — `pnpm run db:migrate` (drizzle-kit's migrate command)
— never `db:push` and never `db:seed` (see §5).

If either script isn't there yet or you'd rather do it by hand:

```bash
# Install Docker (skip if already installed)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER" && newgrp docker

# Build and start
cd bille
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.production up -d --build

# Apply migrations (real migrations, not push/seed) — via the "migrate"
# one-off service (see above for why not "exec app ...")
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.production \
  --profile tools run --rm migrate
```

---

## 4. Verify

1. `curl -I https://<your-domain>/login` from your own machine (or just open
   it in a browser) — expect an HTTPS response, not a certificate warning and
   not a connection refusal. Caddy obtains the certificate automatically on
   first request to the domain; the very first hit can take a few seconds
   while that happens.
2. Confirm the padlock in the browser — this is the real check that Caddy's
   ACME challenge succeeded and the cert is trusted, not self-signed.
3. Confirm the login page itself renders (`src/app/(auth)/login/page.tsx`) —
   there's no root `/` route yet, so go straight to `/login`.
4. `docker compose -f deploy/docker-compose.prod.yml ps` — `db`, `redis`,
   `app`, and `caddy` should all show healthy/running.

---

## 5. Create the first owner account

There is currently **no first-run setup wizard or self-service registration**
in this codebase — the only auth route that exists is `/login`. Until that's
built, the first owner account has to be inserted by hand, once, directly
against production Postgres:

```bash
# 1. Hash a real password with the exact same bcrypt settings the app uses
#    (bcryptjs, cost 12 — see src/db/password.ts). Run this inside the app
#    container so the hash comes from the same bcryptjs the app ships with.
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.production \
  exec app node -e "require('bcryptjs').hash(process.argv[1], 12).then(h => console.log(h))" \
  'choose-a-strong-password-here'

# 2. Copy the printed hash (starts with $2a$ or $2b$), then insert the user.
#    Use the same DB user/db name you put in DATABASE_URL above.
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.production \
  exec db psql -U <your-db-user> -d bille -c \
  "INSERT INTO users (email, hashed_password, name, role) VALUES ('you@example.com', '<paste-hash-here>', 'Your Name', 'owner');"
```

`role` must be `'owner'` (the schema also allows `'team_member'` and
`'accountant'`, neither of which can administer settings). `id`,
`is_active`, `created_at`, and `updated_at` all have sane defaults and don't
need to be specified.

Log in at `/login` with that email and password. Once the settings area and
a proper first-run wizard exist, replace this section with a link to that
flow and delete the manual `psql` step — it's a stopgap, not the intended
long-term path.

**Never run `pnpm run db:seed` against this database.** It exists purely for
local development, is not idempotent-safe to run twice with intent, and
creates a well-known, publicly-documented login (`owner@bille.test` /
`password123`) — anyone who has read this repo's source knows those
credentials. Running it in production hands out an admin account to whoever
looks.

---

## 6. Ongoing deploys

For every deploy after the first:

```bash
cd bille
./deploy/deploy.sh
```

This is expected to: `git pull`, rebuild the `app` image, run
`pnpm run db:migrate` for any new migrations, then recreate the `app`
container with the new image (`db`, `redis`, and `caddy` are left alone
unless their own images changed). Expect a few seconds of downtime on
container swap — there's no blue/green or rolling-restart setup here, which
is a reasonable trade for a single-tenant self-hosted app on a single small
VM.

If `deploy/deploy.sh` doesn't exist yet or behaves differently, the manual
equivalent is:

```bash
git pull
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.production build app
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.production \
  --profile tools run --rm migrate
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.production up -d app
```

Run migrations *before* recreating the `app` container so a bad migration
fails loud right here, before the new code (and any live traffic) depends on
a schema that never landed — this is what `deploy/deploy.sh` itself does
(build, then migrate, then `up -d`). Migrations run against the dedicated
`migrate` service, not `exec app ...` — the running `app` container is a
pruned Next.js standalone image with neither `drizzle-kit` nor a working
`pnpm`; `migrate` targets the Dockerfile's `build` stage instead, which has
both (see `deploy/docker-compose.prod.yml`).

The placeholder `worker` service in `deploy/docker-compose.prod.yml` has no
start command wired up yet — there is no separate BullMQ worker process in
this codebase as of this writing (recurring invoices and any other queued
jobs don't run yet). Leave it as whatever placeholder/commented form the
compose file has it in until that worker entrypoint actually exists; don't
invent a start command for it here.

---

## 7. Backups

**This stack has no automated Postgres backup.** That is a real gap, not an
oversight to shrug off — close it before any real client data goes into this
instance. The named volume behind `db` protects you from a container
recreate, but not from disk failure, a bad migration, an accidental
`DELETE`, or the VM itself being terminated.

Minimum viable version — a small wrapper script plus a cron entry that calls
it (cron entries don't reliably support line-continuation, so keep the actual
logic in a script and keep the crontab line itself trivial):

```bash
# ~/bille/backup-db.sh — not part of this repo, just documented here
#!/usr/bin/env bash
set -euo pipefail
cd /home/<you>/bille
mkdir -p /home/<you>/backups
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.production \
  exec -T db pg_dump -U <your-db-user> bille | gzip > "/home/<you>/backups/bille-$(date +%F).sql.gz"
find /home/<you>/backups -name 'bille-*.sql.gz' -mtime +14 -delete
```

```bash
chmod +x ~/bille/backup-db.sh
# crontab -e, add:
0 3 * * * /home/<you>/bille/backup-db.sh >> /home/<you>/backups/backup.log 2>&1
```

Two more things a real backup story needs, both currently missing:
- **Off-box copy.** A dump sitting next to the database it backs up doesn't
  survive the VM being lost — sync `backups/` somewhere else (object storage,
  another host) on the same cron, or a separate one.
- **The `uploads/` volume.** Client logos and brand assets live on disk (see
  `src/lib/brand/storage.ts`), not in Postgres — back up that named volume
  too (`docker run --rm -v <uploads-volume>:/data -v $(pwd)/backups:/backup alpine tar czf /backup/uploads-$(date +%F).tar.gz -C /data .`
  is the same idea, containerized so it works regardless of where the volume
  actually lives on the host).

None of this is implemented by anything in `deploy/` today — it's described
here so it isn't quietly assumed to exist.

---

## 8. What this runbook does not cover

This gets Bille online with HTTPS and a working login. It is **not** a full
production checklist. Explicitly out of scope here:

- **SMTP, payment provider, and Xero credentials.** Configured after deploy,
  through the app's own Settings UI (`src/app/(app)/settings/...`), stored in
  the database. Nothing to do at the infrastructure layer.
- **Automated Postgres backups.** See §7 — not implemented, described but not
  built.
- **Error monitoring** (e.g. Sentry or similar). Not wired up. Right now the
  only visibility into a production error is `docker compose logs app`.
- **Log aggregation / rotation.** Docker's default `json-file` log driver has
  no size cap out of the box — left unattended, container logs can fill the
  VM's disk over a long enough time. Nothing here rotates or ships them
  anywhere.
- **A first-run setup wizard.** See §5 — the manual `psql` insert is a
  stopgap for a flow that doesn't exist yet.
- **The BullMQ worker.** See §6 — no worker entrypoint exists in the
  codebase yet, so nothing queued (recurring invoices, etc.) actually runs
  in this deployment today.
- **Zero-downtime / rolling deploys, horizontal scaling, multi-region.** Not
  a fit for a single free-tier VM in the first place.

Treat all of the above as follow-up work, not as implicitly handled.
