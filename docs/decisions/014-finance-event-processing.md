# ADR 014 — Processamento de eventos financeiros

## Status

Aceito (Execução 04)

## Contexto

Consumidores Outbox/BullMQ podem reprocessar eventos. Duplicidade de títulos é inaceitável.

## Decisão

- Fila dedicada `finance`.
- Tabela `processed_events` com `idempotencyKey` único.
- `recognitionKey` único em AP/AR.
- JobId BullMQ derivado da chave do outbox.
- Após 8 falhas o outbox marca `DEAD`.

## Consequências

Reprocessamento é seguro; observabilidade via logs do worker e status do outbox.
