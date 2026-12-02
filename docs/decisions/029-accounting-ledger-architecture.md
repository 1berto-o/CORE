# ADR 029 — Arquitetura Contábil: Partidas Dobradas, Separação Financeiro vs. Contabilidade e Integração Idempotente

- **Status**: Aceito
- **Data**: 2026-12-02

## Contexto

Com os domínios operacionais já consolidados no CORE (Comercial, Estoque/Compras, Financeiro Operacional, Produção/MRP, Logística, CRM, Projetos/Contratos, RH e BPM), tornou-se necessário introduzir a escrituração contábil oficial (`AccountingModule`) seguindo o regime de competência, partidas dobradas, fechamento de períodos/exercícios e demonstrações contábeis, sem reescrever nem substituir o ledger financeiro operacional (`FinanceModule`, ADR 013).

## Decisão

1. **Separação explícita entre Financeiro Operacional e Contabilidade**:
   - O `FinanceModule` permanece responsável por títulos a pagar/receber (`Payable`, `Receivable`), parcelas, liquidações N:N (`FinanceSettlement`), transferências, conciliação e saldos operacionais de caixa/banco (`FinanceMovement`).
   - O `AccountingModule` mantém exclusivamente planos de contas hierárquicos (`AccountingChart`, `AccountingAccount`), exercícios e períodos contábeis (`AccountingFiscalYear`, `AccountingPeriod`), diários (`AccountingJournal`), lançamentos de partidas dobradas (`AccountingEntry`, `AccountingEntryLine`, `AccountingEntryReversal`), saldos materializados por conta/período (`AccountingAccountBalance`) e regras de contabilização automática (`AccountingPostingRule`, `AccountingIntegration`).
   - O ledger financeiro não é substituído nem duplicado dentro do ledger contábil; os dois domínios comunicam-se via eventos Outbox transacionais e contrato interno.

2. **PostgreSQL como Fonte da Verdade + Decimal Estrito**:
   - Lançamentos contabilizados (`POSTED` / `REVERSED`) são imutáveis: após contabilização não é permitida edição nem exclusão; correções ocorrem exclusivamente via estorno rastreável (`AccountingEntryReversal`) gerando lançamento inverso (`EST-...`).
   - Todos os cálculos monetários e validações de partida dobrada utilizam `Prisma.Decimal(19, 4)` (`accounting-engine.ts`), proibindo aritmética binária em ponto flutuante (`number` IEEE-754).
   - A tabela materializada `AccountingAccountBalance` acelera consultas de Balancete, Balanço e DRE, sendo atualizada **na mesma transação SQL** com ordenação determinística de `SELECT ... FOR UPDATE` por `(companyId, periodId, accountId)` e proteção otimista (`version`) no `AccountingEntry`. Os endpoints de verificação e reconstrução (`GET /accounting/balances/verify` e `POST /accounting/balances/rebuild`) conferem e reconstroem saldos a partir de `AccountingEntryLine` (fonte da verdade).

3. **Contabilização Automática por Regras Configuráveis e Falha Explícita**:
   - Eventos de domínio (`inventory.stock_received`, `finance.payable_recognized`, `finance.payment_posted`, `finance.receivable_recognized`, `finance.receipt_posted`, `finance.transfer_posted`, `finance.reversal_posted`, `inventory.stock_dispatched`, `inventory.stock_adjusted`, `production.material_issued`, `production.finished_goods_received`, `logistics.reverse_received`) são consumidos de forma idempotente pelo worker BullMQ (`QUEUE_NAMES.ACCOUNTING`) e processados via `AccountingIntegrationService` usando `AccountingPostingRule`.
   - Não há contabilização silenciosa sem regra válida, sem custo confiável (`ZERO_OR_MISSING_COST`), ou em período fechado (`PERIOD_CLOSED`): falhas são registradas em `AccountingIntegration` (`status = FAILED`) com emissão de `accounting.integration.failed` para reprocessamento seguro e auditado após correção.
   - Reconhecimento vs. Liquidação: recebimento de mercadoria debita **Estoque** e credita **Recebimentos a Faturar / GR-IR** (`2.1.01.002`); o reconhecimento de AP debita **GR-IR** (`2.1.01.002`) e credita **Fornecedores** (`2.1.01.001`), evitando dupla apropriação; a liquidação baixa **Fornecedores/Clientes** contra **Banco** com tratamento exato de taxas, juros/multas, descontos e adiantamentos.

4. **Encerramento Real de Exercício (ARE) e Abertura Patrimonial**:
   - O encerramento de exercício (`POST /accounting/fiscal-years/:id/close`) exige todos os períodos fechados e gera um lançamento contábil real (`CLOSING`, `ENC-...`) zerando receitas, deduções, custos e despesas na conta transitória `5.1.01.001` (Apuração do Resultado do Exercício) e transferindo o resultado líquido para `2.3.02.001` (Lucros ou Prejuízos Acumulados), preparando os saldos de abertura patrimoniais para o exercício seguinte sem apagar ou alterar lançamentos originais.

5. **Escopo Preparado para Futura Adequação Fiscal/Tributária Brasileira**:
   - O modelo contempla naturezas `DEBIT`/`CREDIT`, hierarquia sintética/analítica compatível com plano referencial brasileiro, classificação `dreGroup`/`balanceGroup`, `externalRefCode` para futuro mapeamento ECD/ECF, datas distintas de documento/competência/contabilização e dimensões gerenciais (`costCenterId`, `departmentId`, `projectId`, `contractId`, `partnerId`), mantendo fora desta execução obrigações acessórias (SPED, ECD/ECF, NF-e/NFS-e, apuração tributária completa).

## Consequências

- Qualquer novo evento operacional que exija impacto contábil deve possuir código explícito em `AccountingIntegrationService` e regra ativa em `AccountingPostingRule`, mantendo rastreabilidade ponta a ponta até o documento de origem.
- O worker (`apps/worker/src/accounting-worker.ts`) mantém recuperação periódica contra `outbox_events` e `accounting_integrations` no PostgreSQL usando assinatura HMAC-SHA256 para acionar a API interna, garantindo tolerância a reinicializações sem perda de eventos.
