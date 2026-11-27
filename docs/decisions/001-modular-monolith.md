# ADR 001 — Monólito modular

## Status

Aceito

## Contexto

CORE precisa evoluir por módulos de negócio com time enxuto na fundação.

## Decisão

Monólito modular NestJS + apps web/worker no mesmo repositório pnpm, sem microsserviços.

## Consequências

Deploy único simplificado; fronteiras por módulos; possibilidade futura de extrair workers/módulos sem reescrita estrutural.
