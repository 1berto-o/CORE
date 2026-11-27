# ADR 003 — Transactional Outbox + BullMQ

## Status

Aceito

## Contexto

Eventos internos precisam de publicação confiável sem barramento distribuído complexo.

## Decisão

Tabela `outbox_events` escrita na mesma transação da operação; worker faz poll e publica no BullMQ com jobId = idempotencyKey; falhas com backoff e status DEAD.

## Consequências

Entrega at-least-once com idempotência; sem Kafka nesta fase.
