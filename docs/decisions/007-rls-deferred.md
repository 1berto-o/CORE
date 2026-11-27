# ADR 007 — RLS PostgreSQL adiado

## Status

Aceito (adiado com justificativa)

## Contexto

Prisma reutiliza conexões do pool. Políticas RLS via `SET LOCAL app.current_org` exigem wrapping transacional garantido em **todas** as queries; falha parcial vaza dados entre tenants.

## Decisão

Manter isolamento na aplicação (filtros por `organizationId` do contexto autenticado + testes anti-vazamento). RLS fica como endurecimento futuro com middleware de conexão dedicado.

## Consequências

Segurança atual depende de disciplina de queries; testes de isolamento continuam obrigatórios.
