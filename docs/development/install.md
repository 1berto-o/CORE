# Guia de instalação e execução local

## Pré-requisitos

- Node.js 20+
- pnpm 9+ (`npm install -g pnpm@9.15.0 --prefix "$HOME/.local"`)
- Docker + Docker Compose
- Git

## Passos

```bash
cp .env.example .env
export PATH="$HOME/.local/bin:$PATH"

docker compose up -d postgres redis minio
pnpm install
pnpm --filter @core/contracts build
pnpm db:generate
pnpm db:migrate:deploy
pnpm db:seed

pnpm --filter @core/api start   # ou: pnpm --filter @core/api dev
pnpm --filter @core/worker dev
pnpm --filter @core/web dev
```

Acesse http://localhost:5173 com `admin@core.local` / `CoreAdmin!2024`.

### Seed e migrations no Docker

A imagem da API sobe com `prisma:migrate:deploy` + `prisma:seed` (idempotente) antes do processo Nest.
Para reexecutar o seed em um container já em execução:

```bash
docker compose exec api pnpm --filter @core/api prisma:seed
```

Não use `pnpm exec prisma db seed` dentro do container: o comando suportado é o script `prisma:seed` (tsx), alinhado ao `package.json` e ao CMD da imagem. Migrations e seed permanecem separados (`migrate deploy` ≠ seed).

## Testes

```bash
pnpm test:api
pnpm test:e2e
```
