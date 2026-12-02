# Eventos, worker e arquivos

## Outbox

Operações auditáveis e criações relevantes gravam `outbox_events`. O worker:

1. Claim atômico (`PENDING/FAILED` → `PROCESSING`)
2. Publica na fila BullMQ adequada
3. Marca `PUBLISHED` ou `FAILED`/`DEAD`

## Filas

- `audit`
- `maintenance`
- `outbox` (genérica)
- `finance`, `accounting`, `fiscal`, `workflow`, `integrations`, `webhooks`, `webhooks-dlq`
- `analytics` (processamento analítico desacoplado e non-blocking — ver `docs/architecture/analytics.md`)

## MinIO

- Bucket privado `core-files`
- Object key: `{organizationId}/{uuid}`
- Validação MIME/tamanho
- Download via URL pré-assinada curta
- Metadados em `stored_files`
