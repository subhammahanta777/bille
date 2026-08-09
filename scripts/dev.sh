#!/usr/bin/env bash
# Starts the dev server with the Node version pinned in .nvmrc.
# Needed because nvm only puts node/pnpm on PATH for interactive shells, and
# tooling that spawns the server non-interactively would otherwise fail.
set -euo pipefail

cd "$(dirname "$0")/.."

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [ -s "$NVM_DIR/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh"
  nvm use >/dev/null 2>&1 || true
fi

exec pnpm run dev "$@"
