# ADR 012 — Reconhecimento de contas a pagar no recebimento

## Status

Aceito (Execução 04)

## Contexto

Aprovar um pedido de compra não cria obrigação financeira automática — mercadoria pode não chegar. Recebimentos parciais são comuns.

## Decisão

Gerar AP somente em recebimento confirmado (`purchasing.purchase_order_received` / goods receipt), proporcional a `quantityReceived * unitCost`. Cada recebimento possui chave `AP:GR:{id}:inst:{n}` para impedir duplicidade.

## Consequências

- Pedidos aprovados sem RM não aparecem em contas a pagar.
- Recebimentos parciais geram reconhecimento parcial acumulativo sem duplicar valores já reconhecidos em RMs anteriores.
