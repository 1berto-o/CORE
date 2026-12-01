# ADR 025 — Conversão de lead CRM em BusinessPartner

## Status

Aceito (Execução 07)

## Contexto

Leads são entidades leves de prospecção; clientes reais vivem em `BusinessPartner` e alimentam orçamentos e pedidos. Precisamos de conversão explícita sem duplicar cadastros por documento na organização.

## Decisão

- Endpoint `POST /crm/leads/:id/convert-partner` executa transação única:
  - Se `partnerId` informado, valida e opcionalmente marca `isCustomer`.
  - Senão, reutiliza parceiro existente pelo `document` ou cria novo com validação CPF/CNPJ.
  - Lead passa para status `CONVERTED` com `convertedAt` e `partnerId`; segunda conversão retorna `409`.
- Eventos: `crm.lead_converted` + `partner.created` quando houver criação.
- Timeline registra entidades `LEAD` e `PARTNER`.

## Consequências

- Oportunidades podem referenciar `partnerId` após conversão para `convert-to-quotation`.
- Não há conversão automática silenciosa; RBAC exige `crm.leads.convert`.
- Documento ausente no lead impede criação automática de parceiro (erro 400).