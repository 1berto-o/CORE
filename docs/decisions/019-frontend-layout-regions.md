# ADR 019 — Layout com regiões de scroll independentes

## Status

Aceito (Execução 05)

## Contexto

O menu lateral compartilhava o scroll do documento, deslocando header e conteúdo.

## Decisão

Shell `h-screen overflow-hidden` com sidebar e main com `overflow-y-auto` próprios; header fixo na coluna principal; sidebar recolhível.

## Consequências

Navegação estável em ERP denso; assets de marca padronizados em `apps/web/public/assets/brand/` (servidos em `/assets/brand/`), conforme `docs/architecture/assets.md`.
