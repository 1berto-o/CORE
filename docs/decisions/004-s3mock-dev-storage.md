# ADR 004 — S3Mock para armazenamento local

## Status

Aceito (ambiente desta execução)

## Contexto

As imagens `minio/minio` e `quay.io/minio/minio` não puderam ser baixadas (acesso negado/401) neste ambiente.

## Decisão

Usar `adobe/s3mock` no Docker Compose de desenvolvimento, mantendo o cliente S3 (`minio` SDK) na aplicação. A API de objetos permanece S3-compatible; em produção recomenda-se MinIO ou AWS S3 reais.

## Consequências

Console MinIO (9001) não está disponível; porta 9000 mapeia o endpoint S3 do S3Mock. Buckets iniciais via `initialBuckets`.
