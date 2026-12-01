# ADR 024 — Reversa via StockLedger

## Status
Aceito (Execução 06)

## Contexto
Devoluções não podem contornar o ledger nem reintegrar sem inspeção.

## Decisão
Fluxo DRAFT→…→RECEIVED→INSPECTING→CLOSED. Destinações: REINTEGRATE (RETURN), QUARANTINE (RETURN+BLOCK), SCRAP (RETURN+SCRAP). Sem inspeção não há movimentação de estoque.

## Consequências
Rastreabilidade completa; quarentena usa blocked do saldo materializado.
