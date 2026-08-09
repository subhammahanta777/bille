# syntax=docker/dockerfile:1
#
# Bille — production image.
#
# Three stages: install deps (this is what triggers Puppeteer's own Chromium
# download, exactly as `pnpm install` already does in local dev), build the
# Next.js standalone server, then assemble the smallest runtime image that
# can run it.
#
# ARM64 hosts (e.g. Oracle Ampere A1) — READ THIS:
# This image builds and runs fine on linux/arm64: Node, Next.js, Postgres and
# Redis clients have no architecture issue here. Puppeteer does. Google only
# publishes "Chrome for Testing" — the browser Puppeteer downloads for
# itself — for linux64 (x86_64); there is no linux/arm64 build. Puppeteer's
# own platform detection does not fail or warn about this: on an arm64 Linux
# host it silently downloads the x86_64 binary anyway, which cannot execute
# on aarch64 without x86 emulation on the host. Concretely: the app will
# start and serve pages normally, and PDF/print generation (src/lib/render,
# src/lib/export/pdf.ts — anything that calls `puppeteer.launch()`) will fail
# at the moment it's used. Verified against the live Chrome for Testing
# manifest and @puppeteer/browsers' own platform-to-download-folder mapping
# at the time this Dockerfile was written; not something this Dockerfile can
# fix on its own (see the deployment docs/runbook for options).
ARG NODE_VERSION=24-slim

# -----------------------------------------------------------------------------
# Stage 1: deps — locked, reproducible install. This is the stage that runs
# Puppeteer's postinstall, which downloads its own Chromium into
# $PUPPETEER_CACHE_DIR.
# -----------------------------------------------------------------------------
FROM node:${NODE_VERSION} AS deps
WORKDIR /app

# ca-certificates: both pnpm's registry fetches and Puppeteer's Chromium
# download need TLS trust roots, and a slim base doesn't guarantee they're
# present. unzip: Puppeteer downloads Chromium as a zip archive and extracts
# it itself during `pnpm install` — without a zip archiver on $PATH the
# extraction fails outright (confirmed by actually running this build: "no
# zip archiver is available. Install `unzip`" is Puppeteer's own error, not a
# guess).
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    unzip \
    && rm -rf /var/lib/apt/lists/*

# Pin pnpm to the version this repo was authored against (package.json's
# "packageManager" field) via corepack, which node:*-slim ships already.
RUN corepack enable && corepack prepare pnpm@11.20.0 --activate

# Puppeteer defaults to `$HOME/.cache/puppeteer`. Pin the path explicitly so
# the runtime stage knows exactly where to copy it from, regardless of which
# user/$HOME this stage happens to run as (root, here).
ENV PUPPETEER_CACHE_DIR=/home/node/.cache/puppeteer

# Manifests only, for layer caching: this install is re-run only when one of
# these three files changes, not on every source edit.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# -----------------------------------------------------------------------------
# Stage 2: build — compile the Next.js standalone server.
# -----------------------------------------------------------------------------
FROM node:${NODE_VERSION} AS build
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@11.20.0 --activate

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Route/page types aren't generated implicitly by `next build` the way
# `next dev` generates them on the fly.
RUN pnpm exec next typegen

# `src/env.ts` Zod-validates these at module import time, and `next build`
# imports every route module (even force-dynamic ones) to collect its page
# data — so the build fails without *some* value here, even though no route
# actually queries the database or Redis at build time (verified: the only
# static routes are /_not-found, /reset, and /api/v1/openapi.json, none of
# which touch either). These are placeholders for the build step only, never
# baked into the runtime image below — real values come from the host's
# environment at container start (see render.yaml / docker-entrypoint.sh).
ENV DATABASE_URL="postgresql://build:build@localhost:5432/build" \
    REDIS_URL="redis://localhost:6379"
RUN pnpm run build

# This repo has no `public/` directory yet. The standalone copy step below
# expects one to exist (Next only emits it if it was there at build time), so
# guarantee it regardless.
RUN mkdir -p /app/public

# -----------------------------------------------------------------------------
# Stage 3: runtime — slim Debian, not Alpine: Puppeteer's Chromium needs
# glibc and real shared libraries, and doesn't run reliably on musl without
# extra work. Holds just the standalone server, the static assets Next
# excludes from it, and the Chromium Puppeteer already downloaded in stage 1
# (so the running container never needs outbound access to download it).
# -----------------------------------------------------------------------------
FROM node:${NODE_VERSION} AS runtime
WORKDIR /app

# Headless Chromium's shared-library dependencies, per Puppeteer's own
# documented Debian/Ubuntu list (puppeteer.dev troubleshooting guide,
# "Chrome doesn't launch on Linux"). Verified installable on this exact base
# (Debian 12 "bookworm", which node:24-slim currently ships) at the time this
# file was written — see the ARM64 note above and this task's blockers for
# what a real deploy should still confirm.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    fonts-liberation \
    lsb-release \
    wget \
    xdg-utils \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libcairo2 \
    libcups2 \
    libdbus-1-3 \
    libdrm2 \
    libexpat1 \
    libfontconfig1 \
    libgbm1 \
    libglib2.0-0 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libx11-6 \
    libx11-xcb1 \
    libxcb1 \
    libxcomposite1 \
    libxcursor1 \
    libxdamage1 \
    libxext6 \
    libxfixes3 \
    libxi6 \
    libxkbcommon0 \
    libxrandr2 \
    libxrender1 \
    libxss1 \
    libxtst6 \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    PUPPETEER_CACHE_DIR=/home/node/.cache/puppeteer

# node:*-slim already ships an unprivileged `node` user (uid/gid 1000) — the
# web process runs as that user, never root. `uploads/` is created here so
# the volume mount point below exists with the right owner before the app
# ever tries to write to it.
RUN mkdir -p /app/uploads "$PUPPETEER_CACHE_DIR" \
    && chown -R node:node /app /home/node/.cache

COPY --from=deps --chown=node:node /home/node/.cache/puppeteer /home/node/.cache/puppeteer

# Full `node_modules` from the build stage, BEFORE the standalone copy below.
# `next build`'s standalone output traces only the modules the *web server*
# imports, so it deliberately excludes devDependencies like drizzle-kit —
# there would be no way to run migrations from this image otherwise, and a
# PaaS deploy (Render, etc.) typically gives you no separate shell/release
# step to run them from anywhere else. The standalone COPY that follows lands
# its own (smaller, traced) `node_modules` on top of this one; Docker COPY
# merges directories rather than replacing them, so nothing traced is lost —
# this just adds back what tracing intentionally left out, for the migration
# step alone. See deploy/docker-entrypoint.sh.
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/drizzle.config.ts ./drizzle.config.ts
COPY --from=build --chown=node:node /app/src/db/migrations ./src/db/migrations
COPY --from=build --chown=node:node /app/src/db/schema.ts ./src/db/schema.ts

COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static

COPY --chown=node:node deploy/docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x ./docker-entrypoint.sh

# Logo/brand uploads (src/lib/brand/storage.ts) are written to disk under
# BILLE_UPLOAD_DIR, which defaults to `<cwd>/uploads` — `/app/uploads` here,
# since the standalone server is started from WORKDIR /app. Mount a named
# volume at this path in compose/systemd, or uploaded logos vanish on every
# container recreation. Render's free tier has no persistent-disk option at
# all — on Render specifically, uploaded logos do not survive a redeploy or
# restart until either the app's storage backend is pointed at external
# object storage, or the service is upgraded to a paid instance type with a
# disk attached. See docs/deployment-render.md.
VOLUME ["/app/uploads"]

USER node
EXPOSE 3000

ENTRYPOINT ["./docker-entrypoint.sh"]
