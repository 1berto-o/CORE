# ADR 021 — Cálculo de frete determinístico

## Status
Aceito (Execução 06)

## Contexto
Cotações precisam ser comparáveis e auditáveis sem APIs externas de mapas.

## Decisão
Tabelas de frete com faixas peso/volume e origem/destino; função pura `calculateFreightAmount` com Decimal; cotação gera opções ordenadas por valor.

## Consequências
Sem inventar distâncias/tempos. Integrações geográficas futuras não alteram o contrato das tabelas.
