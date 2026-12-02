# Operações

## Portas

| Serviço | Porta |
|---|---|
| Web | 5173 |
| API | 3000 |
| PostgreSQL | 5432 |
| Redis | 6379 |
| MinIO API | 9000 |
| MinIO Console | 9001 |

## Backup / restore

```bash
./infrastructure/scripts/backup-db.sh ./tmp/backup.sql.gz
./infrastructure/scripts/restore-db.sh ./tmp/backup.sql.gz
```

## Logs

```bash
docker compose logs -f api worker postgres redis minio
```

## Bootstrap, Migrations e Dados de Demonstração

- Na inicialização normal do container `api`, apenas `prisma:migrate:deploy` e `prisma:bootstrap` (sincronização não destrutiva de permissões RBAC) são executados automaticamente.
- Seeds demonstrativos (`pnpm db:seed`) **não** rodam automaticamente por padrão (`AUTO_SEED_ON_BOOT=false`), evitando alterações não intencionais em bancos persistidos.
- Para preparar dados de demonstração em desenvolvimento local, execute explicitamente:
  ```bash
  pnpm db:migrate:deploy
  pnpm db:bootstrap
  pnpm db:seed
  ```

## Segurança Worker-to-API (`WORKER_INTERNAL_SECRET`)

- Endpoints internos do worker fiscal usam assinatura HMAC-SHA256 com `WORKER_INTERNAL_SECRET` (>= 32 caracteres, distinto de `JWT_ACCESS_SECRET`).
- Em `production`, a ausência de `WORKER_INTERNAL_SECRET` falha fechado (`401`), salvo ativação explícita e temporária de `WORKER_HMAC_LEGACY_FALLBACK=true` durante migração controlada.

## Produção (orientação)

- Não publicar Postgres/Redis/MinIO em portas públicas
- `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=strict` ou `lax` conforme topologia
- Segredos (`JWT_*`, `CSRF_SECRET`, `WORKER_INTERNAL_SECRET`) via vault/secret manager
- TLS no ingress/nginx
- `SEED_ENABLED=false` e `AUTO_SEED_ON_BOOT=false`
