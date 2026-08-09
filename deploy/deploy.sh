#!/usr/bin/env bash
#
# Run this on every subsequent deploy (after deploy/first-deploy.sh has run
# once). Safe to re-run.
#
#   1. git pull the latest code
#   2. build the images
#   3. run drizzle migrations in a one-off container, BEFORE touching the
#      running app -- a bad migration fails loud here, before it can take
#      down live traffic
#   4. (re)start the stack with docker compose up -d
#   5. prune dangling images left behind by the old build

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_ROOT"

COMPOSE_FILE="deploy/docker-compose.prod.yml"
ENV_FILE="deploy/.env.production"
COMPOSE=(docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE")

echo "==> Bille deploy"
echo "    repo root: $REPO_ROOT"

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  echo "ERROR: docker / docker compose not found. Run deploy/first-deploy.sh first." >&2
  exit 1
fi

if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: $ENV_FILE not found. Run deploy/first-deploy.sh first, then fill it in." >&2
  exit 1
fi

if [ ! -f "$COMPOSE_FILE" ]; then
  echo "ERROR: $COMPOSE_FILE not found in this checkout." >&2
  exit 1
fi

# ---------------------------------------------------------------------------
# 1. Update code
# ---------------------------------------------------------------------------
if [ -n "$(git status --porcelain)" ]; then
  echo "ERROR: working tree has uncommitted changes -- refusing to deploy over them:" >&2
  git status --short >&2
  exit 1
fi

echo "==> git pull"
git pull --ff-only

# ---------------------------------------------------------------------------
# 2. Build images
# ---------------------------------------------------------------------------
echo "==> Building images"
"${COMPOSE[@]}" build

# ---------------------------------------------------------------------------
# 3. Migrate BEFORE restarting the app -- fail loud on a bad migration,
#    before any traffic hits the new code.
# ---------------------------------------------------------------------------
echo "==> Running database migrations"
# Targets the "migrate" service (see deploy/docker-compose.prod.yml), not
# "app" -- the runtime app image is pruned and has neither drizzle-kit nor a
# working pnpm, only the "build" stage that "migrate" targets does.
"${COMPOSE[@]}" --profile tools run --rm migrate

# ---------------------------------------------------------------------------
# 4. (Re)start the stack with the new images
# ---------------------------------------------------------------------------
echo "==> Starting services"
"${COMPOSE[@]}" up -d

# ---------------------------------------------------------------------------
# 5. Clean up dangling images from the previous build
# ---------------------------------------------------------------------------
echo "==> Pruning dangling images"
docker image prune -f

echo
echo "==> Deploy complete."
"${COMPOSE[@]}" ps
