# ADR 005 — Cadastro compartilhado de parceiros

## Status

Aceito

## Contexto

Cliente e fornecedor frequentemente representam a mesma pessoa/organização.

## Decisão

Modelo `BusinessPartner` único por tenant, com flags `isCustomer`/`isSupplier`, endereços e contatos relacionados. Endpoints `/customers` e `/suppliers` são fachadas do mesmo agregado.

## Consequências

Evita duplicação de documento; permite papéis simultâneos; consultas filtradas por papel.
