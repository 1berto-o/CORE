# Módulo Contabilidade e Razão Geral (`AccountingModule`)

## 1. Visão Geral e Princípios

O `AccountingModule` implementa a escrituração contábil oficial e a geração de demonstrações no CORE ERP (`apps/api/src/modules/accounting`, `apps/worker/src/accounting-worker.ts`, `apps/web/src/pages/accounting`).

### Separação Financeiro vs. Contabilidade
- **Financeiro (`FinanceModule`)**: títulos a pagar/receber, parcelas, liquidações N:N, transferências bancárias, conciliação e saldo operacional das contas financeiras.
- **Contabilidade (`AccountingModule`)**: planos de contas, exercícios e períodos fiscais, diários, lançamentos de partidas dobradas, razão, balancete, apuração de resultado, balanço patrimonial e DRE.
- O ledger contábil **não substitui** o ledger financeiro; ambos permanecem separados e integrados por eventos Outbox idempotentes.

### Invariantes Contábeis Garantidos pelo Backend
1. **Partidas dobradas exatas**: soma dos débitos = soma dos créditos em `Prisma.Decimal(19, 4)`, mínimo de 2 linhas por lançamento contabilizado, sem valores nulos, zero ou negativos e sem tolerância arbitrária.
2. **Contas analíticas e ativas**: contas sintéticas (`isAnalytical = false`), inativas (`INACTIVE`) ou de outro plano/empresa são rejeitadas na escrituração.
3. **Imutabilidade**: após contabilização (`POSTED` ou `REVERSED`), linhas, datas, contas e valores não podem ser alterados nem excluídos. Correções ocorrem apenas via estorno rastreável (`AccountingEntryReversal` -> `EST-...`).
4. **Regime de competência e proteção de período**: datas distintas de documento (`documentDate`), competência (`competenceDate`) e contabilização (`postingDate`). Períodos fechados (`CLOSED`) bloqueiam lançamentos comuns e integrações automáticas.
5. **Isolamento multi-tenant e multiempresa**: todas as rotas e serviços validam `organizationId`, permissões RBAC (`@core/contracts`) e vínculo do usuário à empresa via `AuthorizationService.assertCompanyAccess`.
6. **PostgreSQL como fonte da verdade**: saldos materializados (`AccountingAccountBalance`) são atualizados atomicamente na mesma transação com lock determinístico `FOR UPDATE` e conferíveis/reconstruíveis a partir das linhas contabilizadas (`GET /accounting/balances/verify` e `POST /accounting/balances/rebuild`).

---

## 2. Modelo de Dados (Prisma)

Migration: `apps/api/prisma/migrations/20261202100000_accounting_domain/migration.sql`

- `AccountingChart` (`accounting_charts`): planos de contas modelo (`isTemplate`) ou por empresa (`PC-ACME-SP`, `PC-ACME-RJ`, `PC-BETA`), com versionamento de origem (`clonedFromId`).
- `AccountingAccount` (`accounting_accounts`): hierarquia com prevenção de ciclos, código único no plano, `nature` (`DEBIT` | `CREDIT`), `accountType` (`ASSET`, `LIABILITY`, `EQUITY`, `REVENUE`, `DEDUCTION`, `COST`, `EXPENSE`, `CLOSING`), `isAnalytical`, `balanceGroup`, `dreGroup`, `externalRefCode` (preparado para futuro mapeamento referencial ECD/ECF).
- `AccountingFiscalYear` (`accounting_fiscal_years`): exercícios fiscais por empresa com validação anti-sobreposição e status (`OPEN`, `CLOSED`).
- `AccountingPeriod` (`accounting_periods`) e `AccountingPeriodHistory`: períodos mensais com histórico de transições (`OPEN`, `CLOSE`, `REOPEN`) e justificativa obrigatória na reabertura.
- `AccountingJournal` (`accounting_journals`): diários contábeis (`DIARIO`, `FIN`, `COM`, `EST`, `PRD`, `ENC`).
- `AccountingEntry` (`accounting_entries`), `AccountingEntryLine` (`accounting_entry_lines`) e `AccountingEntryReversal` (`accounting_entry_reversals`): cabeçalho com numeração sequencial (`LCT-`, `EST-`, `ENC-`), controle otimista (`version`), origem operacional (`sourceModule`, `sourceDocType`, `sourceDocId`, `sourceDocNumber`), chave de idempotência e dimensões gerenciais por linha (`costCenterId`, `departmentId`, `projectId`, `contractId`, `partnerId`, `branchId`).
- `AccountingAccountBalance` (`accounting_account_balances`): saldo materializado por `(companyId, periodId, accountId)` com `openingDebit/Credit`, `periodDebit/Credit`, `closingDebit/Credit`.
- `AccountingPostingRule` (`accounting_posting_rules`) e `AccountingPostingRuleHistory`: regras configuráveis por evento, subtipo (`sourceDocType`), contas D/C, template de histórico, prioridade e histórico de versões.
- `AccountingIntegration` (`accounting_integrations`): fila auditável de integrações automáticas com `outboxEventId` único, `idempotencyKey`, `status` (`PENDING`, `RETRY`, `PROCESSED`, `FAILED`, `IGNORED`), contagem de tentativas e vínculo ao lançamento gerado.
- `AccountingFiscalYearClosing` (`accounting_fiscal_year_closings`): registro imutável do encerramento anual vinculado ao `closingEntryId`.

---

## 3. Plano de Contas Padrão e Premissas

O seed (`apps/api/prisma/seed.ts`) cria o modelo `TEMPLATE-BR-PADRAO` (53 contas estruturadas em 4 níveis) e instancia planos ativos para as empresas padrão (`PC-ACME-SP`, `PC-ACME-RJ`, `PC-BETA`), com destaque para:

- **1 Ativo (`DEBIT`)**: `1.1.01.001` Caixa Geral, `1.1.01.002` Bancos Conta Movimento, `1.1.02.001` Adiantamentos a Fornecedores, `1.1.03.001` Clientes a Receber, `1.1.04.001` Estoque de Mercadorias e Insumos, `1.1.04.002` Produtos em Elaboração (WIP), `1.1.04.003` Estoque de Produtos Acabados.
- **2 Passivo e PL (`CREDIT`)**: `2.1.01.001` Fornecedores a Pagar, `2.1.01.002` Obrigações por Recebimento (GR/IR), `2.1.01.003` Fretes a Pagar, `2.1.02.001` Adiantamentos Recebidos de Clientes, `2.1.03.001` Obrigações de Pessoal a Pagar (preparação), `2.3.01.001` Capital Social Integralizado, `2.3.02.001` Lucros ou Prejuízos Acumulados.
- **3 Receitas e Deduções**: `3.1.01.001` Receita de Vendas de Mercadorias (`CREDIT`), `3.1.01.002` Receita de Prestação de Serviços (`CREDIT`), `3.1.02.001` Devoluções e Abatimentos de Vendas (`DEBIT`), `3.1.02.002` Descontos Incondicionais Concedidos (`DEBIT`), `3.2.01.001` Receitas Financeiras e Descontos Obtidos (`CREDIT`), `3.2.01.002` Ganhos e Sobras de Inventário (`CREDIT`).
- **4 Custos e Despesas (`DEBIT`)**: `4.1.01.001` CMV, `4.1.02.001` Perdas e Refugos de Produção, `4.1.03.001` Custos com Fretes e Transportes, `4.1.04.001` Perdas e Ajustes Negativos de Inventário, `4.2.01.001` Despesas com Pessoal e Benefícios, `4.2.02.001` Despesas Administrativas e Gerais, `4.3.01.001` Despesas, Juros e Tarifas Financeiras.
- **5 Apuração (`RESULT`)**: `5.1.01.001` Apuração do Resultado do Exercício (ARE).

### Premissas e Limitações Documentadas
- **Moeda funcional**: `BRL` por padrão (sem reavaliação multi-moeda / variação cambial IFRS nesta execução).
- **Tributação / Fiscal BR**: não calcula nem escritura ICMS, IPI, PIS, COFINS, ISS, retenções, NF-e/NFS-e, SPED, ECD ou ECF. O campo `externalRefCode` prepara o plano para futura vinculação referencial na execução fiscal.
- **Reconhecimento de Receita e AP**: alinhado às ADRs 011 e 012 do CORE (AP no recebimento de mercadoria; AR na expedição confirmada). O uso da conta transitória GR/IR (`2.1.01.002`) evita duplicidade entre entrada de estoque (`inventory.stock_received`) e reconhecimento do título a pagar (`finance.payable_recognized`).
- **RH e Contratos**: RH ainda não possui folha de pagamento completa; portanto as contas de obrigações e despesas de pessoal (`2.1.03.001`, `4.2.01.001`) ficam preparadas sem gerar provisões fictícias. Contratos não geram lançamento na ativação — apenas nos eventos financeiros reais e dimensões (`contractId`).
- **Produção e Custos**: somente gera partidas quando o evento fornece custo confiável positivo; movimentações com custo zero ou ausente são marcadas como `FAILED` (`ZERO_OR_MISSING_COST`) para conferência em vez de inventar valores.

---

## 4. Regras de Contabilização e Integrações Automáticas

O seed registra **22 regras ativas** (e histórico v1 em `AccountingPostingRuleHistory`) cobrindo os módulos operacionais:

| Evento Outbox | Subtipo (`sourceDocType`) | Débito | Crédito | Observação |
|---|---|---|---|---|
| `inventory.stock_received` | `GOODS_RECEIPT` | `1.1.04.001` Estoque | `2.1.01.002` GR/IR | Entrada física pelo custo recebido |
| `finance.payable_recognized` | `GOODS_RECEIPT` | `2.1.01.002` GR/IR | `2.1.01.001` Fornecedores | Zera GR/IR ao reconhecer AP |
| `finance.payable_recognized` | `LOGISTICS_LOAD` | `4.1.03.001` Fretes | `2.1.01.001` Fornecedores | Não duplica AP de logística |
| `finance.payable_recognized` | `MANUAL` / `CONTRACT` | `4.2.02.001` Despesas Adm. | `2.1.01.001` Fornecedores | Com `contractId` quando aplicável |
| `finance.payment_posted` | `PAYMENT` / `ADVANCE_PAYMENT` | `2.1.01.001` / `1.1.02.001` / `4.3.01.001` | `1.1.01.002` Bancos | Alocado, adiantamento, taxas e juros |
| `finance.receivable_recognized` | `SHIPMENT` / `MANUAL` / `CONTRACT` | `1.1.03.001` Clientes | `3.1.01.001` / `3.1.01.002` | Sem dupla receita no pedido |
| `finance.receipt_posted` | `RECEIPT` / `ADVANCE_RECEIPT` | `1.1.01.002` Bancos / `4.3.01.001` | `1.1.03.001` / `2.1.02.001` / `3.2.01.001` | Alocação parcial/total e adiantamento |
| `finance.transfer_posted` | `FINANCE_TRANSFER` | `1.1.01.002` Bancos | `1.1.01.001` Caixa | Transferência entre contas financeiras |
| `finance.reversal_posted` | `FINANCE_REVERSAL` | Espelha estorno financeiro | Espelha estorno financeiro | Rastreia liquidação original |
| `inventory.stock_dispatched` | `SHIPMENT` | `4.1.01.001` CMV | `1.1.04.001` Estoque | Exige custo positivo confiável |
| `inventory.stock_adjusted` | `ADJUST_POS` / `ADJUST_NEG` | `1.1.04.001` / `4.1.04.001` | `3.2.01.002` / `1.1.04.001` | Ajuste positivo ou negativo |
| `logistics.reverse_received` | `REVERSE_LOGISTICS` | `1.1.04.001` Estoque | `4.1.01.001` CMV | Reintegração física na reversa |
| `production.material_issued` | `ISSUE` / `RETURN` / `SCRAP` | `1.1.04.002` / `1.1.04.001` / `4.1.02.001` | `1.1.04.001` / `1.1.04.002` | Consumo WIP, retorno ou refugo |
| `production.finished_goods_received` | `FG_RECEIPT` | `1.1.04.003` Acabados | `1.1.04.002` WIP | Transferência WIP -> Acabado |

---

## 5. Fechamento, Demonstrações e Fórmulas

- **Fechamento de Período** (`POST /accounting/periods/:id/close`): bloqueia se houver lançamentos `DRAFT` no período, integrações pendentes/com falha (`PENDING`, `RETRY`, `FAILED`) ou divergência `D ≠ C`. Reabertura (`POST /accounting/periods/:id/reopen`) exige permissão `accounting.closing.reopen`, justificativa e gera trilha em `AccountingPeriodHistory` + `AuditLog`.
- **Fechamento de Exercício** (`POST /accounting/fiscal-years/:id/close`): valida todos os períodos fechados, bloqueia execução duplicada, gera lançamento `ENC-...` zerando contas de resultado contra `5.1.01.001` (ARE) e transferindo para `2.3.02.001`, e prepara os saldos de abertura patrimoniais no exercício seguinte quando já criado (`POST /accounting/fiscal-years`).
- **Fórmulas da DRE** (`buildIncomeStatement`):
  - `Receita Líquida = Receita Operacional Bruta - Deduções e Devoluções`
  - `Lucro Bruto = Receita Líquida - Custos (CMV)`
  - `Resultado Operacional = Lucro Bruto - Despesas Operacionais e Pessoal`
  - `Resultado Líquido = Resultado Operacional + Receitas Financeiras + Outras Receitas - Despesas Financeiras`

---

## 6. Worker, Resiliência e Endpoints Internos

O worker `apps/worker/src/accounting-worker.ts` consome `QUEUE_NAMES.ACCOUNTING`:
1. Quando `outbox-publisher.ts` publica eventos operacionais elegíveis, enfileira job idempotente (`jobId = acct__<outboxEventId>`) com retry exponencial (`attempts: 5`, `backoff: 3000ms`).
2. A cada 10 segundos executa recuperação direta no PostgreSQL buscando:
   - `AccountingIntegration` em `PENDING` ou `RETRY` (cujo `nextRetryAt <= now`),
   - `OutboxEvent` publicados nos últimos 10 minutos que ainda não possuam registro em `accounting_integrations`.
3. Aciona `POST /api/v1/accounting/internal/process-event/:outboxEventId` autenticado com HMAC-SHA256 (`x-worker-timestamp`, `x-worker-signature`, janela de 5 minutos).

---

## 7. Como Executar Testes e Demonstrar os 10 Cenários Contábeis

```bash
# 1. Testes unitários (regras de engine, partidas dobradas, DRE, encerramento)
pnpm --filter @core/api test -- accounting-engine.spec.ts

# 2. Testes de integração (RBAC, multi-tenant/empresa, concorrência e os 10 cenários contábeis)
pnpm --filter @core/api test -- accounting.integration.spec.ts

# 3. Suite completa da API
pnpm --filter @core/api test

# 4. E2E Playwright (Console Contábil Web)
pnpm --filter @core/web exec playwright test e2e/accounting-ui.spec.ts
```

O teste `apps/api/test/accounting.integration.spec.ts` cria uma empresa isolada (`ContabTest`) e executa de ponta a ponta com valores controlados os 10 cenários obrigatórios (reconhecimento de AP via PO/GR, pagamento parcial com taxa bancária, reconhecimento de AR via expedição, recebimento parcial de cliente, movimentação/CMV de estoque, estorno rastreável, fechamento de período, bloqueio em período fechado + reprocessamento pós-reabertura, apuração de resultado/encerramento de exercício e conferência de balancete/balanço/DRE/razão/dimensões).
