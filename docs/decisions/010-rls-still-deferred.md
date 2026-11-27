# ADR 010 — RLS permanece adiado (reavaliação Execução 03)

## Contexto

Reavaliamos Row-Level Security com Prisma + pool de conexões.

## Decisão

Manter isolamento na camada de aplicação. RLS só será introduzido com session variables por transação e testes de vazamento de pool — ainda não garantido com segurança no setup atual.

## Consequências

Multi-tenant continua filtrado por `organizationId` nos serviços. Pendência documentada.
