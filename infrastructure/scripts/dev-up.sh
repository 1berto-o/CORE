#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

export PATH="$HOME/.local/bin:$PATH"

if [[ ! -f .env ]]; then
  cp .env.example .env
  echo "Created .env from .env.example"
fi

echo "Starting infrastructure (postgres, redis, minio/s3mock)..."
docker compose up -d postgres redis minio

echo "Waiting for postgres..."
until docker compose exec -T postgres pg_isready -U core -d core >/dev/null 2>&1; do
  sleep 1
done

echo "Installing dependencies..."
pnpm install

echo "Generating Prisma client & applying migrations..."
pnpm db:generate
pnpm db:migrate:deploy || pnpm --filter @core/api exec prisma migrate dev --name init --skip-seed
pnpm db:seed

echo "CORE infrastructure ready."
echo "  API:    http://localhost:3000/api/v1"
echo "  Docs:   http://localhost:3000/api/docs"
echo "  Web:    http://localhost:5173"
echo "  MinIO:  http://localhost:9001"
echo ""
echo "Run: pnpm dev"
