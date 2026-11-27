# ADR 013 — Ledger financeiro e liquidação N:N

## Status

Aceito (Execução 04)

## Contexto

Saldos de caixa/banco e títulos abertos precisam permanecer consistentes sob concorrência e estornos.

## Decisão

1. Ledger append-only (`FinanceMovement`) com lock de conta e saldo materializado.
2. Liquidações (`FinanceSettlement`) com alocações N:N; adiantamentos ficam em `unallocatedAmount`.
3. Estorno = nova liquidação `REVERSAL` + movimentos inversos, nunca delete.
4. Transferências gravam OUT e IN na mesma transação.

## Consequências

Relatórios e extratos derivam do ledger; saldos não são editáveis diretamente.
