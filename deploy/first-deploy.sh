#!/usr/bin/env bash
#
# One-time setup for a fresh Ubuntu VM. Safe to re-run (every step checks
# whether it already happened before doing anything).
#
# What it does:
#   1. Installs Docker Engine + the Compose plugin from Docker's own apt
#      repo (NOT Ubuntu's older docker.io package).
#   2. Adds the current user to the `docker` group.
#   3. Creates the host directories that back the app's persistent volumes.
#   4. Copies deploy/.env.production.example -> deploy/.env.production
#      (only if it doesn't already exist) and tells you to fill it in.
#
# After this, edit deploy/.env.production and run deploy/deploy.sh.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_ROOT"

echo "==> Bille first-time deploy setup"
echo "    repo root: $REPO_ROOT"

# ---------------------------------------------------------------------------
# sudo helper — run as the invoking user, only escalate for system changes.
# ---------------------------------------------------------------------------
if [ "$(id -u)" -eq 0 ]; then
  SUDO=""
else
  if ! command -v sudo >/dev/null 2>&1; then
    echo "ERROR: not running as root and 'sudo' is not installed." >&2
    echo "       Re-run as root, or install sudo, then try again." >&2
    exit 1
  fi
  SUDO="sudo"
fi

# ---------------------------------------------------------------------------
# 1. Docker Engine + Compose plugin (official Docker apt repo)
# ---------------------------------------------------------------------------
if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  echo "==> Docker + Compose plugin already installed, skipping ($(docker --version))."
else
  echo "==> Installing Docker Engine + Compose plugin from Docker's official apt repo..."

  if [ ! -r /etc/os-release ]; then
    echo "ERROR: /etc/os-release not found; this script only supports Ubuntu." >&2
    exit 1
  fi
  # shellcheck disable=SC1091
  . /etc/os-release
  if [ "${ID:-}" != "ubuntu" ]; then
    echo "ERROR: this script adds Docker's *Ubuntu* apt repo, but detected ID='${ID:-unknown}'." >&2
    echo "       Install Docker Engine + the Compose plugin manually for your distro, then re-run." >&2
    exit 1
  fi

  $SUDO apt-get update
  $SUDO apt-get install -y ca-certificates curl

  $SUDO install -m 0755 -d /etc/apt/keyrings
  if [ ! -f /etc/apt/keyrings/docker.asc ]; then
    $SUDO curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
    $SUDO chmod a+r /etc/apt/keyrings/docker.asc
  fi

  ARCH="$(dpkg --print-architecture)"
  echo "deb [arch=${ARCH} signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    | $SUDO tee /etc/apt/sources.list.d/docker.list >/dev/null

  $SUDO apt-get update
  $SUDO apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

  echo "==> Docker installed: $(docker --version)"
fi

# ---------------------------------------------------------------------------
# 2. Let the current user run docker without sudo
# ---------------------------------------------------------------------------
NEEDS_RELOGIN=0
if [ "$(id -u)" -ne 0 ]; then
  if id -nG "$USER" | grep -qw docker; then
    echo "==> $USER is already in the 'docker' group."
  else
    echo "==> Adding $USER to the 'docker' group."
    $SUDO usermod -aG docker "$USER"
    NEEDS_RELOGIN=1
  fi
fi

# ---------------------------------------------------------------------------
# 3. Persistent data directories
#
# deploy/docker-compose.prod.yml bind-mounts these as the backing store for
# two named volumes that must survive `docker compose up` recreating
# containers:
#   deploy/data/uploads     -> logo/brand uploads (src/lib/brand/storage.ts)
#   deploy/data/caddy_data  -> Caddy's ACME account state + issued TLS certs
# Postgres and Redis use plain Docker-managed named volumes and need no
# host directory here.
# ---------------------------------------------------------------------------
mkdir -p deploy/data/uploads deploy/data/caddy_data
echo "==> Data directories ready: deploy/data/uploads, deploy/data/caddy_data"

# ---------------------------------------------------------------------------
# 4. deploy/.env.production
# ---------------------------------------------------------------------------
ENV_EXAMPLE="deploy/.env.production.example"
ENV_FILE="deploy/.env.production"

if [ ! -f "$ENV_EXAMPLE" ]; then
  echo "ERROR: $ENV_EXAMPLE not found in this checkout. Pull the latest code and re-run." >&2
  exit 1
fi

if [ -f "$ENV_FILE" ]; then
  echo "==> $ENV_FILE already exists, leaving it untouched."
else
  cp "$ENV_EXAMPLE" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  cat >&2 <<'EOF'

############################################################
# ACTION REQUIRED
# Created deploy/.env.production from the example file.
# Edit it now and fill in EVERY placeholder value:
#
#     nano deploy/.env.production
#
# This file holds real secrets (DB password, session secret,
# etc). NEVER commit it. It's already covered by the repo's
# .env* gitignore rule -- double check before any `git add -A`
# or `git add -f` that it stays untracked.
############################################################

EOF
fi

echo
echo "==> First-time setup done."
if [ "$NEEDS_RELOGIN" -eq 1 ]; then
  echo "    Log out and back in (or run: newgrp docker) so your user can run docker without sudo."
fi
echo "    Next steps:"
echo "      1. Edit deploy/.env.production and fill in every value."
echo "      2. Point this VM's DNS and firewall (ports 80/443) at it."
echo "      3. Run: deploy/deploy.sh"
