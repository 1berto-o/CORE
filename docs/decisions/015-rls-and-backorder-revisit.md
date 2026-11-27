# ADR 015 — Reavaliação RLS e backorder

## Status

Aceito (Execução 04) — RLS permanece adiado; backorder não implementado

## RLS

Prisma reutiliza conexões do pool. `SET LOCAL app.organization_id` exige garantia de reset por transação; sem middleware comprovadamente seguro o risco de vazamento entre tenants permanece. Isolamento continua no backend (filtros `organizationId` + RBAC). Ver ADR 007/010.

## Backorder

A arquitetura de reservas com ledger e `available = onHand - reserved - blocked` permite futura política de backorder (pedido confirmado sem reserva total) sem quebrar saldo não-negativo, desde que:

- confirmação de pedido aceite reserva parcial explícita;
- fulfillment só separe o reservado;
- financeiro reconheça apenas o expedido (já o caso).

Nesta execução backorder **não** é ativado: confirmação de venda exige disponibilidade.
