#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
FILE="${1:?Usage: restore-db.sh <backup.sql.gz>}"
gunzip -c "$FILE" | docker compose exec -T postgres psql -U "${POSTGRES_USER:-core}" -d "${POSTGRES_DB:-core}"
echo "Restore completed from $FILE"
