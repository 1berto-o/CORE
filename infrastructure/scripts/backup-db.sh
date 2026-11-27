#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
STAMP=$(date +%Y%m%d_%H%M%S)
OUT="${1:-./tmp/core_backup_${STAMP}.sql.gz}"
mkdir -p "$(dirname "$OUT")"
docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-core}" "${POSTGRES_DB:-core}" | gzip > "$OUT"
echo "Backup written to $OUT"
