# ADR 023 — Reconhecimento de frete a pagar

## Status
Aceito (Execução 06)

## Contexto
Custos de transporte devem gerar AP uma única vez, alinhado ao padrão de ProcessedEvent.

## Decisão
Ao completar carga, emite `logistics.freight_cost_ready`. Worker cria Payable `AP:LOAD:{id}:inst:1` com partner da transportadora. Idempotência via ProcessedEvent + recognitionKey.

## Consequências
Sem títulos duplicados; frete realizado = contratado + adicionais.
