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
- **Rate limiting e proteção SSRF:** chamadas à API pública usam janela deslizante atômica em Redis (`60s`); em `production`, indisponibilidade do Redis falha fechado (`503`) sem liberar tráfego ilimitado (fallback em memória ativo apenas em `development`/`test`). `POST /api/v1/integrations/oauth/token` possui throttle específico de `60 req/min` por `client_id`. Webhooks em produção exigem `https://`, ignoram `HTTP_PROXY`/`HTTPS_PROXY`, validam todos os registros A/AAAA e conectam diretamente aos IPs validados (`ssrf-guard.ts`, com failover sequencial seguro apenas para erros TCP pré-resposta), rejeitando redirecionamentos 3xx por padrão (`INTEGRATION_ALLOW_PRIVATE_WEBHOOKS=false`).

## BI e Analytics — Observabilidade e Recuperação de Falhas (Execução 14)

- **Fila e worker dedicados:** o worker processa eventos analíticos na fila isolada `analytics` (`QUEUE_NAMES.ANALYTICS`), executa sincronização incremental periódica a cada 5 minutos e reconciliação horária via endpoints internos HMAC (`WORKER_INTERNAL_SECRET`). Falhas na fila `analytics` não bloqueiam filas operacionais.
- **Como identificar falhas ou defasagem:**
  1. Acessar `/analytics/operations` ou `GET /api/v1/analytics/operations`.
  2. Verificar domínios com `status = DEGRADED`, `failedEventsTotal > 0`, `dataLagSeconds` elevado ou `reconciliationStatus = VARIANCE_DETECTED`.
  3. Inspecionar `analytics_job_runs` (`status = FAILED`, `error_message`) e eventos `analytics.job.failed` em `outbox_events`.
- **Procedimentos de recuperação:**
  1. **Falha transitória ou worker reiniciado:** o BullMQ reexecuta automaticamente; caso necessário, acionar `Sincronizar` na tela `/analytics/operations` ou `POST /api/v1/analytics/sync`.
  2. **Reconstrução determinística de domínio (ex.: após correção de regra ou eventos muito atrasados):** acionar `Reprocessar` (`POST /api/v1/analytics/sync` com `{ "domain": "...", "rebuild": true }`).
  3. **Divergência entre OLTP e Analytics:** executar `Reconciliar & Corrigir` (`POST /api/v1/analytics/reconcile` com `{ "autoFix": true }`), validando o histórico gerado em `analytics_reconciliation_logs` (`AUTO_FIXED` / `MATCHED`).

## Control Plane, Licenciamento e Provisionamento (Execução 15)

- **Variáveis de ambiente:**
  - `CORE_DEPLOYMENT_MODE`: `SAAS` (padrão) ou `ENTERPRISE_DEDICATED`.
  - `CORE_INSTALLATION_KEY`: identificador único da instalação (padrão `core-saas-primary`).
  - `CORE_VERSION`: versão declarada da instalação (padrão `1.15.0`).
  - `CONTROL_PLANE_URL`: URL opcional do Control Plane central em topologias remotas.
  - `CONTROL_PLANE_LICENSE_KEY_ID`: identificador da chave de assinatura ativa (padrão `cp-key-v1`).
  - `CONTROL_PLANE_LICENSE_SECRET`: segredo HMAC (>= 32 chars, distinto de `JWT_ACCESS_SECRET`; obrigatório em `production` para `ENTERPRISE_DEDICATED`).
  - `CONTROL_PLANE_LICENSE_PREVIOUS_SECRET`: segredo anterior mantido temporariamente durante rotação de chaves.
  - `LICENSE_GRACE_PERIOD_HOURS`: janela de tolerância offline após expiração da licença (padrão `72`h).
  - `ENTITLEMENT_CACHE_TTL_SECONDS`: TTL do cache de entitlements por organização (padrão `60`s).
  - `ENTITLEMENT_LEGACY_FALLBACK`: manter `true` durante migração de organizações legadas sem assinatura explícita.
- **Rotação de chaves de assinatura (sem indisponibilidade):**
  1. Copiar o segredo atual de `CONTROL_PLANE_LICENSE_SECRET` para `CONTROL_PLANE_LICENSE_PREVIOUS_SECRET`.
  2. Definir o novo segredo (>= 32 chars) em `CONTROL_PLANE_LICENSE_SECRET` e atualizar `CONTROL_PLANE_LICENSE_KEY_ID` (ex.: `cp-key-v2`).
  3. Reiniciar API/Worker, reemitir licenças Enterprise com o novo `keyId` e remover `CONTROL_PLANE_LICENSE_PREVIOUS_SECRET` apenas após expiração/substituição de todas as licenças antigas.
- **Operação SaaS vs Enterprise Dedicated & Recuperação:**
  - O worker executa varredura periódica (`sweepControlPlaneLifecycle` a cada 60s) para atualizar heartbeat da instalação local, expirar assinaturas vencidas sem `autoRenew` e transicionar licenças (`ACTIVE` → `GRACE_PERIOD` → `EXPIRED`).
  - Em instalações Enterprise temporariamente desconectadas, validar/reconciliar o envelope local via `POST /api/v1/control-plane/licenses/verify` (ou `POST /api/v1/control-plane/installations/:id/sync` com `offlineSyncRecovery: true` quando a conectividade retornar).

## Produção (orientação)

- Não publicar Postgres/Redis/MinIO em portas públicas
- `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=strict` ou `lax` conforme topologia
- Segredos (`JWT_*`, `CSRF_SECRET`, `WORKER_INTERNAL_SECRET`, `INTEGRATION_ENCRYPTION_KEY`, `INTEGRATION_TOKEN_SECRET`) via vault/secret manager
- TLS no ingress/nginx
- `SEED_ENABLED=false`, `AUTO_SEED_ON_BOOT=false` e `INTEGRATION_ALLOW_PRIVATE_WEBHOOKS=false`
