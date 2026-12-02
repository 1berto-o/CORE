# Arquitetura do Domínio Fiscal e Tributário Brasileiro (`FiscalModule`)

## 1. Fronteiras e Propriedade de Dados

O domínio fiscal foi modelado em `apps/api/src/modules/fiscal/` com tabelas próprias no schema Prisma (`fiscal_*`, `tax_rules*`, `company_fiscal_profiles`, `catalog_item_fiscal_profiles`):

- **Propriedade exclusiva:** Módulos externos (Comercial, Estoque, Compras, Financeiro, Logística, Contabilidade) nunca alteram tabelas internas do domínio fiscal diretamente.
- **Integração assíncrona via Outbox/BullMQ:** Eventos confirmados (`sales_order.confirmed`, `fulfillment.shipment_confirmed`, `purchasing.purchase_order_received`, `inventory.transfer_dispatched`) são consumidos de forma idempotente por `FiscalIntegrationService` (fila `fiscal` em `apps/worker/src/fiscal-worker.ts`). A comunicação interna worker -> API utiliza assinatura HMAC-SHA256 com segredo dedicado `WORKER_INTERNAL_SECRET` (>= 32 caracteres), separado de `JWT_ACCESS_SECRET` e com política fail-closed em produção.
- **Contratos públicos síncronos:**
  - Integração ao Financeiro (`FiscalTaxObligation` -> `Payable`) usa chave de reconhecimento idempotente `AP:FISCAL_OBLIGATION:<obligationId>`, nunca duplicando obrigações já geradas por Compras ou Logística.
  - Integração à Contabilidade (`postApurationToAccounting`) utiliza exclusivamente `AccountingService.createEntry` com chave `fiscal-apuration-acct:<apurationId>`, evitando qualquer duplicidade com regras de receita ou CMV já contabilizadas.

## 2. Motor Tributário Versionado e Reforma Tributária

O motor puro `apps/api/src/common/fiscal/tax-engine.ts` opera estritamente com `Prisma.Decimal` e arredondamento `ROUND_HALF_UP`:

- Suporte a `ICMS`, `ICMS_ST` (com MVA e dedução de ICMS próprio), `IPI`, `PIS`, `COFINS`, `ISS` e tributos da transição da Reforma Tributária (`IBS`, `CBS`, `IS`), respeitando o modo configurado na empresa (`LEGACY`, `TRANSITION_COEXISTENCE`, `DUAL_VAT_FULL`).
- Regras versionadas em `TaxRule` + `TaxRuleVersion` (`DRAFT`, `ACTIVE`, `SUPERSEDED`, `INACTIVE`). Alterações legislativas geram nova versão sem modificar snapshots gravados em `FiscalDocumentItemTax`.
- Detecção explícita de conflitos (`TaxRuleConflictError` -> HTTP `409 Conflict`) caso múltiplas regras ativas empatem em prioridade e especificidade para o mesmo tributo/item.

## 3. Limitações Legais e Escopo de Conformidade

- **Autorização fiscal externa (SEFAZ/Prefeituras):** O sistema prepara, valida estruturalmente (NCM 8 dígitos, CEST 7 dígitos, CFOP 4 dígitos compatível com direção/escopo, UF, origem 0–8) e armazena XML rascunho marcado com `transmissionStatus = NOT_TRANSMITTED` e `autorizacaoSefaz="false"`. Nenhum documento é declarado autorizado sem integração homologada e certificado digital externo (jamais armazenados no repositório).
- **Obrigações acessórias (`SPED_FISCAL`, `EFD_CONTRIBUICOES`, `ECD`, `ECF`):** Executam pré-validação cadastral, conferência de apuração/divergências e preview estrutural interno (`INTERNAL_PREPARATION_ONLY`), sem reivindicar validação oficial em PVA ou transmissão à RFB/SEFAZ.
- **Regras da Reforma Tributária:** Alíquotas-teste preparatórias de 2026 (`0,10%` IBS / `0,90%` CBS conforme EC 132/2023 e LC 214/2025) configuradas de forma versionada para coexistência; alíquotas definitivas futuras dependem de publicação legal estadual/municipal/federal e devem ser cadastradas como novas versões de regra conforme vigência.
