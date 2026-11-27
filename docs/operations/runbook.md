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

## Produção (orientação)

- Não publicar Postgres/Redis/MinIO em portas públicas
- `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=strict` ou `lax` conforme topologia
- Segredos via vault/secret manager
- TLS no ingress/nginx
- `SEED_ENABLED=false`
