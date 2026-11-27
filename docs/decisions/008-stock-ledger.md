# ADR 008 — Livro de movimentações + saldo materializado

## Contexto

O CORE precisa de estoque confiável, concorrente e auditável, integrado a compras e vendas.

## Decisão

1. `StockMovement` é imutável (append-only).
2. `StockBalance` é materializado e atualizado na mesma transação do movimento, com lock pessimista.
3. Reservas usam o campo `reserved` e registros em `StockReservation`.
4. Correções usam movimentos compensatórios (ajuste/inventário), nunca UPDATE no histórico.

## Consequências

Reconstrução de saldo a partir do livro é possível. Performance de leitura de saldo é O(1). Concorrência protegida por `FOR UPDATE`.
