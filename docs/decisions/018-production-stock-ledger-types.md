# ADR 018 — Tipos de movimento ISSUE/PRODUCTION/SCRAP

## Status

Aceito (Execução 05)

## Contexto

Produção precisa distinguir consumo fabril, entrada de acabado e refugo no ledger único.

## Decisão

Estender `StockMovementType` com `ISSUE`, `PRODUCTION` e `SCRAP`, mantendo o serviço de ledger como única via de alteração de saldo.

## Consequências

Relatórios de estoque e auditoria passam a discriminar origem produtiva sem segundo livro.
