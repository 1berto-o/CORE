# ADR 006 — Snapshots em documentos comerciais

## Status

Aceito

## Contexto

Preços e dados de cliente mudam ao longo do tempo.

## Decisão

Orçamentos e pedidos gravam `partnerSnapshot`, `paymentSnapshot` e linhas com código/nome/preço/quantidade congelados. Alterações futuras em tabelas de preço não reescrevem documentos.

## Consequências

Rastreabilidade; auditoria confiável; integração futura com estoque/financeiro sem reprocessar preço histórico.
