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

- Endpoints internos do worker fiscal e de integrações/webhooks usam assinatura HMAC-SHA256 com `WORKER_INTERNAL_SECRET` (>= 32 caracteres, distinto de `JWT_ACCESS_SECRET`).
- Em `production`, a ausência de `WORKER_INTERNAL_SECRET` falha fechado (`401`), salvo ativação explícita e temporária de `WORKER_HMAC_LEGACY_FALLBACK=true` durante migração controlada.

## Plataforma de Integrações e Webhooks (Execução 13)

- Variáveis obrigatórias em produção:
  - `INTEGRATION_ENCRYPTION_KEY`: segredo >= 32 caracteres para cifra AES-256-GCM de `signingSecret` de webhooks e segredos inbound.
  - `INTEGRATION_TOKEN_SECRET`: segredo >= 32 caracteres (distinto de `JWT_ACCESS_SECRET`) para tokens OAuth 2.0 `client_credentials` (`/api/v1/integrations/oauth/token`).
  - `INTEGRATION_TOKEN_TTL_SECONDS`: TTL do token M2M (padrão `900`s).
  - `INTEGRATION_ALLOW_PRIVATE_WEBHOOKS`: manter `false` em produção para bloqueio rigoroso de SSRF/IPs privados.
  - `INTEGRATION_WEBHOOK_TIMEOUT_MAX_MS`: teto máximo configurável por endpoint (padrão `15000`ms).
- **DLQ e reprocessamento:** entregas esgotadas após retries com backoff exponencial permanecem em `DEAD_LETTER` e suspendem endpoints ao atingir `failureThreshold`. Operadores com `integrations.webhooks.manage` podem reativar o endpoint e acionar reprocessamento individual pela interface (`/integrations/webhooks`) ou via `POST /api/v1/integrations/deliveries/:id/reprocess`.
- **Rotação de credenciais/segredos:** sempre emitir nova credencial ou rotacionar o segredo antes de revogar a credencial antiga em sistemas parceiros para evitar indisponibilidade durante a janela de transição.
- **Rotação de credenciais/segredos:** sempre emitir nova credencial ou rotacionar o segredo antes de revogar a credencial antiga em sistemas parceiros para evitar indisponibilidade durante a janela de transição.
- **Rate limiting e proteção SSRF:** chamadas à API pública usam janela deslizante atômica em Redis (`60s`); em `production`, indisponibilidade do Redis falha fechado (`503`) sem liberar tráfego ilimitado (fallback em memória ativo apenas em `development`/`test`). `POST /api/v1/integrations/oauth/token` possui throttle específico de `60 req/min` por `client_id`. Webhooks em produção exigem `https://`, ignoram `HTTP_PROXY`/`HTTPS_PROXY`, validam todos os registros A/AAAA e conectam diretamente aos IPs validados (`ssrf-guard.ts`, com failover sequencial seguro apenas para erros TCP pré-resposta), rejeitando redirecionamentos 3xx por padrão (`INTEGRATION_ALLOW_PRIVATE_WEBHOOKS=false`).

## Produção (orientação)

- Não publicar Postgres/Redis/MinIO em portas públicas
- `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=strict` ou `lax` conforme topologia
- Segredos (`JWT_*`, `CSRF_SECRET`, `WORKER_INTERNAL_SECRET`, `INTEGRATION_ENCRYPTION_KEY`, `INTEGRATION_TOKEN_SECRET`) via vault/secret manager
- TLS no ingress/nginx
- `SEED_ENABLED=false`, `AUTO_SEED_ON_BOOT=false` e `INTEGRATION_ALLOW_PRIVATE_WEBHOOKS=false`
