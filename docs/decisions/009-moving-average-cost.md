# ADR 009 — Custo médio móvel ponderado

## Contexto

Recebimentos precisam atualizar custo sem contabilidade completa.

## Decisão

Nas entradas `RECEIPT` confirmadas, recalcular `avg_unit_cost = (onHand*avg + qty*unitCost) / newOnHand` e espelhar em `CatalogItem.avgUnitCost/costPrice`. Transferências não recalculam custo (apenas deslocam quantidade). Ajustes de inventário não alteram custo médio nesta etapa.

## Consequências

Histórico de custo por movimento fica em `StockMovement.unitCost`. Não há custo FIFO/LIFO nesta execução.
