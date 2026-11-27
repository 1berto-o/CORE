# ADR 016 — Snapshot de BOM/roteiro na ordem de produção

## Status

Aceito (Execução 05)

## Contexto

Alterações em estruturas aprovadas não podem mudar ordens já liberadas.

## Decisão

No planejamento/liberação, persistir `bomSnapshot` e `routingSnapshot` JSON na OP. Após `RELEASED`, consumo e apontamentos usam exclusivamente o snapshot.

## Consequências

Versionamento de BOM permanece livre; OPs históricas são imutáveis quanto à estrutura.
