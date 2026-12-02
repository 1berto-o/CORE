# ADR 030 — Arquitetura do Domínio Fiscal e Motor Tributário Versionado

- **Status:** Aceito
- **Data:** 2026-12-02

## Contexto

O CORE ERP necessitava de um domínio fiscal brasileiro preparado para conviver com a legislação tributária atual (ICMS, ICMS-ST, IPI, PIS, COFINS, ISS) e com o período de transição da Reforma Tributária (EC 132/2023 e LC 214/2025 — IBS, CBS e Imposto Seletivo), mantendo isolamento multi-tenant, precisão monetária exata e fronteiras claras com Financeiro e Contabilidade.

## Decisão

1. **Domínio isolado (`FiscalModule`)** no monólito modular com tabelas dedicadas, sem acoplamento direto de escrita por outros módulos e sem dependência circular (`FiscalModule -> AccountingModule` unidirecional apenas para contrato público de contabilização explícita).
2. **Motor puro em `Decimal`** (`computeTaxCalculation`) com snapshots persistidos por item e tributo (`FiscalDocumentItemTax`), garantindo imutabilidade histórica quando regras recebem novas versões.
3. **Detecção explícita de ambiguidade** (`409 Conflict`) quando duas regras ativas possuem idêntica prioridade e especificidade.
4. **Honestidade operacional em XML e SPED:** Separação explícita entre preparação interna validada (`PREPARED_UNTRANSMITTED` / `NOT_TRANSMITTED`) e autorização externa futura; ausência de certificados/segredos no repositório.

## Consequências

- Evoluções legislativas exigem apenas criação de novas `TaxRuleVersion` ou importação de novas `FiscalReferenceTable` com vigência definida, sem reescrever código de domínio.
- Transmissão real à SEFAZ/Prefeituras permanece desacoplada para adaptadores externos futuros com cofre seguro de certificados A1/A3.
