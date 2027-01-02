#!/usr/bin/env bash
set -euo pipefail

source scripts/payload-migration-warning.sh
warn_new_payload_migrations 1

exec pnpm payload migrate:create "$@"
