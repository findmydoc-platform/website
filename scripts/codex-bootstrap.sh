#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if ! command -v sandbox-exec >/dev/null 2>&1; then
  echo "Offline setup requires macOS sandbox-exec to block lifecycle script network access." >&2
  exit 1
fi

NODE_AUTH_TOKEN="${NODE_AUTH_TOKEN:-}" sandbox-exec -p '(version 1) (allow default) (deny network*)' \
  pnpm install --offline --frozen-lockfile
