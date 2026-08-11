# Deploying Bille: Render + Neon (no credit card required)

This is the active deployment path — chosen specifically because none of the
three providers below require a credit card to use their free tier (verify
this is still true when you sign up; provider policies change over time and
this document can't guarantee it).

`docs/deployment.md` describes an alternative, self-managed-VM path. It is
**not** the active plan — it assumed a free VM from a provider like Oracle
Cloud, which turned out to require a card for identity verification. Keep it
only for reference if circumstances change later.

## Known blocker — read this first

As of the last verification pass, **the production Docker image does not yet
build successfully.** A real `docker build .` run against this repo fails
during `pnpm run build` with:

```
Error: You're importing a component that imports react-dom/server. To fix it,
render or return the content directly as a Server Component instead.
```

in both `src/lib/render/render.ts:16` and `src/lib/export/pdf.ts:23` — both
call `renderToStaticMarkup` from `react-dom/server` directly from a module
that's reachable from an App Route / Server Component, which Next.js 16
rejects at build time. This is an application code issue, not a deployment
config issue, and it sits in files that were still being actively built when
this doc was written. **Do not attempt a real Render deploy until this is
fixed and a local `docker build .` completes successfully.**

Everything else in this document — account creation, the three services, env
var wiring — can be done in parallel with that fix; none of it depends on the
image actually building yet.

## 1. Create the three accounts

None of these require a payment method for their free tier as of when this
was written. Do them in any order; they don't depend on each other.

### Neon (Postgres)

1. Sign up at [neon.tech](https://neon.tech).
2. Create a project. Pick a region close to where Render will run (see step
   3) to keep latency low — they don't have to match exactly.
3. Neon gives you a connection string immediately on project creation, of the
   form:
   ```
   postgresql://<user>:<password>@<host>.neon.tech/<database>?sslmode=require
   ```
   Copy it — this is your `DATABASE_URL`. Keep the `?sslmode=require` suffix;
   Neon requires TLS.

### Redis — not needed

Earlier versions of this guide had you create an Upstash Redis for BullMQ.
**Don't.** That pairing was removed, and it is worth understanding why before
anyone reintroduces it:

- Upstash bills **per command**. BullMQ workers *poll* — a blocking read that
  times out and re-issues every few seconds, plus a stalled-job check every 30
  seconds, per worker. Three idle workers consumed a 500,000-command monthly
  allowance without processing a single job.
- The workers ran inside the web service, which Render's free plan **sleeps**
  after ~15 minutes of no traffic. So the daily jobs they existed to run
  largely never fired anyway.

Background work now runs from `POST /api/cron` (see below) against Postgres.
Nothing in the app opens a Redis connection.

If you already have `REDIS_URL` set on a live deployment, **leave it there**
until you have set `PUBLIC_LINK_SECRET` explicitly — the public-link signing
key falls back to deriving itself from `DATABASE_URL` + `REDIS_URL`, so
removing the variable would invalidate every `/pay/<token>` link already sent
to a client.

### Cloudflare R2 (persistent storage for uploaded logos)

Render's free tier has no persistent disk — anything an app writes to its own
container filesystem is gone on the next deploy or restart. Uploaded brand
assets (logos) need somewhere else to live. R2 is genuinely free at this
scale (10GB storage, no egress fees) and S3-compatible, so `src/lib/brand/storage.ts`
talks to it with the standard AWS SDK. Verify the no-card claim still holds
when you sign up.

1. Sign up / log in at [dash.cloudflare.com](https://dash.cloudflare.com).
2. **R2 Object Storage → Create bucket.** Any name/location works.
3. **R2 → Manage R2 API Tokens → Create API Token**, scoped to **Object Read
   & Write**, restricted to that bucket if offered. Copy the **Access Key ID**
   and **Secret Access Key** it gives you — the secret is shown once.
4. Note your **Account ID** (shown on the R2 overview page) — it becomes part
   of the endpoint Bille builds internally
   (`https://<ACCOUNT_ID>.r2.cloudflarestorage.com`), not something you type
   in directly.

If these four env vars (below) aren't all set, the app falls back to writing
to local disk instead of failing — correct for local dev, but means a typo
or missing var in Render fails *silently* (logos just won't persist) rather
than with an error. Double-check all four made it into Render's dashboard.

### System email (Titan Email, info@finvoyce.com)

Four kinds of mail are triggered by the platform itself, not by a business
sending its own invoices — verification, invitation, password reset, and
security notice. These always send from the platform's own mailbox
(`info@finvoyce.com` on Titan Email), regardless of whether, or how, any
individual business has configured its own SMTP under Settings → Email.
That per-business config is a separate mechanism and only ever applies to
the 2 kinds a business sends to its own clients (document delivery, payment
reminders) — see `src/lib/email/config.ts`.

Titan Email's SMTP settings are standard and publicly documented:

- Host: `smtp.titan.email`
- Port: `465` (implicit TLS) or `587` (STARTTLS)
- Username: the full mailbox address (`info@finvoyce.com`)
- Password: that mailbox's password

Set these seven env vars in Render (all `sync: false`, entered directly in
the dashboard, never committed):

- `SYSTEM_SMTP_HOST` — `smtp.titan.email`
- `SYSTEM_SMTP_PORT` — `465`
- `SYSTEM_SMTP_USERNAME` — `info@finvoyce.com`
- `SYSTEM_SMTP_PASSWORD` — the mailbox password
- `SYSTEM_SMTP_SECURE` — `true` for port 465, `false` for 587
- `SYSTEM_MAIL_FROM_NAME` — the display name, e.g. `Bille`
- `SYSTEM_MAIL_FROM_ADDRESS` — `info@finvoyce.com`

If any of these are missing or incomplete in production, sending one of the
4 system emails throws loudly rather than silently writing to the local dev
mailbox — this is account-lifecycle mail a real person may be waiting on, so
a misconfiguration needs to be visible, not swallowed.

### Render (app hosting)

1. Sign up at [render.com](https://render.com), connecting your GitHub
   account so it can see the `bille` repo once it's pushed.
2. Don't create a service yet — do that in step 3 below, once the Docker
   build issue is fixed and the code is pushed.

## 2. Push the code

Once the build issue above is fixed (confirm with a real `docker build .`
that completes), the repo gets pushed to
[github.com/subhammahanta777/bille](https://github.com/subhammahanta777/bille).

## 3. Deploy on Render

1. In the Render dashboard: **New > Blueprint**, pick the `bille` repo.
   Render reads `render.yaml` at the repo root automatically and proposes the
   `bille` web service defined there.
2. Before the first deploy, Render will prompt for the env vars marked
   `sync: false` in `render.yaml`. Fill in:
   - `DATABASE_URL` — the Neon connection string from step 1.
   - `CRON_SECRET` — generate with `openssl rand -hex 32`. Without it no
     background work runs at all (see "Background jobs" below).
   - `APP_URL` — leave a placeholder for now (e.g. `https://placeholder`);
     Render assigns the real URL (`https://bille-<hash>.onrender.com`) once
     the service exists. Come back and update this env var to the real URL
     after the first deploy, then trigger a redeploy — it's used to build
     links in outgoing emails and PDFs, so it needs to be correct before
     those features matter, not before the very first deploy.
   - `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`
     — from the Cloudflare R2 setup above. All four or none; a partial set
     silently falls back to the container's local disk, which then gets
     wiped on the next deploy.
3. Deploy. Render builds the Dockerfile and starts the container.
   `deploy/docker-entrypoint.sh` runs database migrations automatically on
   every start (via `drizzle-kit migrate`, which is idempotent — safe to run
   on every restart) before the server begins accepting requests.
4. Once it's live, open the Render-assigned URL. You should see the login
   page. **Do not** run `pnpm run db:seed` against this database — that
   script creates a well-known test password
   (`owner@bille.test` / `password123`) and must never touch real data.

## 4. Creating the first real owner account

Open `/setup` on the deployed URL and create your own account there — it's
a real self-serve signup, not a one-time-only bootstrap. **Do not** run
`pnpm run db:seed` against this database — that script creates a well-known
test password (`owner@bille.test` / `password123`) and must never touch real
data.

## 5. Known gaps in this path

Be aware of these before relying on this deployment for real client data:

- **Background jobs need a scheduler and a secret.** Recurring invoices,
  payment reminders and email retries all run from `POST /api/cron`. Set
  `CRON_SECRET` on the web service (`openssl rand -hex 32`) and point one
  scheduler at the route hourly — either the `bille-cron` service in
  `.github/workflows/cron.yml` (GitHub Actions — free) or a Render `cron`
  service (**billed**: cron is not covered by the free plan, ~$1/month minimum,
  billed per minute — see the commented-out block at the bottom of
  `render.yaml`). Use one, not both. **Until you do, none of it runs.** Verify
  after deploy by triggering a tick by hand:

  ```
  curl -i -X POST https://<your-domain>/api/cron -H "Authorization: Bearer $CRON_SECRET"
  ```

  A 200 with a JSON body means it works. A 404 means the secret is unset, under
  16 characters, or does not match.
- **No automated Postgres backups.** Neon's free tier has its own retention
  window (check their current docs) but that isn't a substitute for your own
  backup discipline once real data is in there.
- **Render's free web service sleeps after ~15 minutes of no traffic** and
  takes a noticeable few seconds to wake on the next request — acceptable
  for getting started, worth knowing before a client clicks a payment link
  during a quiet period and waits longer than expected. The hourly cron tick
  also wakes it, which is a side benefit rather than the reason for it.

- **PDF rendering is capped at 2 concurrent renders** (`MAX_CONCURRENT_PDFS` in
  `src/lib/render/render.ts`) because the free plan gives 512 MB and a Chromium
  tab laying out a document is not cheap. A third simultaneous download gets a
  503 telling the user to retry. Raise the constant if you move to a plan with
  real memory.

- **Set `PUBLIC_LINK_SECRET` explicitly.** Left unset, the public-link signing
  key is derived from `DATABASE_URL` + `REDIS_URL` — so rotating the database
  password, or removing the now-unused `REDIS_URL`, silently invalidates every
  `/pay/<token>` link already sent to a client.
- SMTP, payment-provider, and Xero credentials are configured through the
  app's own Settings UI after deploy, not as Render env vars — don't go
  looking for them in `render.yaml`.
