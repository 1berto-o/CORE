# ADR 022 — Alocação exclusiva de shipment em carga

## Status
Aceito (Execução 06)

## Contexto
Evitar duplicidade de expedição e conflitos de capacidade.

## Decisão
`LoadShipment.shipmentId` é unique. Capacidade e disponibilidade de veículo/motorista validadas na criação/planejamento/liberação.

## Consequências
Um shipment pertence a no máximo uma carga; alocação concorrente falha com Conflict.
