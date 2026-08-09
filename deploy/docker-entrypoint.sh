#!/bin/sh
# Container entrypoint: migrate, then serve.
#
# Runs on every container start, not just the first. drizzle-kit's `migrate`
# command is idempotent — already-applied migrations are recorded in the
# database and skipped — so this is safe to run on every deploy and every
# restart, and it means a PaaS with no separate "release phase" (Render's free
# tier has no shell/one-off-job step) still gets migrations applied before the
# app starts serving new code.
set -eu

echo "bille: running database migrations..."
node_modules/.bin/drizzle-kit migrate

echo "bille: starting server..."
exec node server.js
