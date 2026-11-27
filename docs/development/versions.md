# Versões escolhidas (execução 01)

| Tecnologia | Versão |
|---|---|
| Node.js | 20.19.2 |
| pnpm | 9.15.0 |
| NestJS | 11.2.12 |
| Prisma / @prisma/client | 6.19.3 |
| React | 19.x |
| Vite | 6.4.6 |
| Tailwind CSS | 3.4.17 |
| BullMQ | 5.34.x |
| PostgreSQL (Docker) | 16-alpine |
| Redis (Docker) | 7-alpine |
| Object storage (Docker) | adobe/s3mock (substituto local do MinIO) |
| Jest | 29.7 |
| Playwright | 1.49+ |
| TypeScript | 5.7+/5.9 |

Lockfile: `pnpm-lock.yaml` na raiz.

## Decisão de armazenamento

A imagem oficial `minio/minio` não estava acessível neste ambiente (registry 401/denied).
Foi adotado `adobe/s3mock` com API S3-compatible. O código da aplicação continua usando o SDK MinIO/S3.
Ver ADR 004.
