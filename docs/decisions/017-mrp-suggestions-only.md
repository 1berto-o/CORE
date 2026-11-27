# ADR 017 — MRP gera apenas sugestões

## Status

Aceito (Execução 05)

## Contexto

Automação completa de compras/produção a partir do MRP pode criar documentos indesejados.

## Decisão

O MRP calcula necessidades e cria `MrpSuggestion` (`OPEN`). Conversão exige aprovação explícita do usuário.

## Consequências

Planejadores controlam o fluxo; reexecuções marcam runs anteriores como `stale`.
