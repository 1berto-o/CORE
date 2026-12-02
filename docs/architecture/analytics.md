# Arquitetura de BI e Analytics (Execução 14)

## 1. Visão Geral e Separação Estrutural

O módulo `AnalyticsModule` (`apps/api/src/modules/analytics/`) transforma os dados operacionais do CORE em **projeções analíticas desacopladas**, mantendo rigorosamente a separação entre:

1. **Origem operacional:** tabelas transacionais dos domínios (`sales_orders`, `payables`, `receivables`, `finance_movements`, `accounting_entries`, `stock_balances`, `stock_movements`, `production_orders`, `logistics_loads`, `projects`, `contracts`, `hr_employees`, `fiscal_documents`, etc.).
2. **Captura de alterações e eventos:** `outbox_events` publica eventos transacionais; o worker (`apps/worker/src/main.ts` + `apps/worker/src/analytics-worker.ts`) encaminha eventos elegíveis para a fila BullMQ isolada `QUEUE_NAMES.ANALYTICS`, sem bloquear filas críticas de negócio.
3. **Processamento analítico (`AnalyticsProjectionService`):** executa projeções determinísticas por `(organizationId, domain)` protegidas por *advisory lock* transacional PostgreSQL (`pg_advisory_xact_lock`), controle de idempotência (`analytics_processed_events`), detecção de duplicatas e tratamento de eventos atrasados (`is_late_event`).
4. **Armazenamento analítico (`analytics_*`):** data marts em PostgreSQL com tabelas de fatos dimensionais (`analytics_domain_facts`) e métricas diárias agregadas (`analytics_daily_metrics`), versionadas por `analytics_model_versions`. **Nunca tratado como fonte da verdade transacional.**
5. **Consultas e agregações (`AnalyticsService`):** endpoints de dashboard executivo, BI setorial, relatórios paginados e exportação CSV leem exclusivamente as tabelas `analytics_*`, com limites de paginação (`pageSize <= 100`, exportação limitada a `2000` registros por chamada), escopo por `organizationId` / `companyId` / `branchId` e auditoria em `audit_logs`.
6. **Camada de apresentação (`apps/web/src/pages/analytics/*`):** console web com Dashboard Executivo (`/analytics`), BI por Domínio (`/analytics/domains`), Relatórios & CSV (`/analytics/reports`) e Operações & Reconciliação (`/analytics/operations`).

---

## 2. Modelagem Analítica e Dimensões

### Tabelas Analíticas (`apps/api/prisma/schema.prisma`)

- `analytics_model_versions`: controle de versão por domínio (`domain`, `model_name`, `version`, `schema_digest`).
- `analytics_sync_states`: *watermark* e telemetria por `(organization_id, domain)` (`status`, `last_synced_at`, `last_event_at`, `last_job_duration_ms`, `events_processed_total`, `events_deduplicated_total`, `late_events_total`, `failed_events_total`, `data_lag_seconds`, `last_reconciled_at`, `reconciliation_status`, `last_error`).
- `analytics_processed_events`: registro único por `(organization_id, projection_key, source_event_key)` garantindo idempotência e sinalizando eventos atrasados (`occurred_at < last_event_at`).
- `analytics_job_runs`: histórico auditável de execuções (`INCREMENTAL_EVENT`, `SCHEDULED_SYNC`, `FULL_REBUILD`, `RECONCILIATION`) com contagem de leitura/escrita, duração e erros.
- `analytics_reconciliation_logs`: trilha de comparação entre totais transacionais autoritativos e agregações analíticas (`MATCHED`, `VARIANCE_DETECTED`, `AUTO_FIXED`).
- `analytics_domain_facts`: fatos dimensionais filtráveis por tempo (`bucket_date`, `period_month`), organização, empresa (`company_id`), filial (`branch_id`), parceiro (`partner_id`/`partner_label`), item (`catalog_item_id`/`item_label`), categoria (`category_id`/`category_label`), centro de custo (`cost_center_id`/`cost_center_label`), departamento (`department_label`), domínio operacional e natureza (`REALIZED`, `FORECAST`, `ESTIMATED`).
- `analytics_daily_metrics`: agregações pré-computadas por `(organization_id, scope_key, domain, metric_key, bucket_date, value_type)`, onde `scope_key = "{companyId|'NONE'}:{branchId|'NONE'}"` impede dupla contagem em agregações multi-nível.

---

## 3. Contratos de Eventos e Estratégia de Atualização

- **Captura incremental:** todo evento publicado na Outbox com domínio mapeado em `ANALYTICS_SOURCE_EVENT_TO_DOMAINS` (`analytics.constants.ts`) é enfileirado em `QUEUE_NAMES.ANALYTICS` de forma *non-blocking* e entregue ao endpoint interno HMAC `POST /api/v1/analytics/internal/events/:outboxEventId`.
- **Eventos de telemetria analítica (`EVENT_TYPES`):**
  - `analytics.projection.updated`
  - `analytics.reconciliation.completed`
  - `analytics.job.failed`
  (Esses eventos nunca são reencaminhados para o fanout analítico, evitando loops.)
- **Idempotência e duplicatas:** inserção via `createMany({ skipDuplicates: true })` em `analytics_processed_events`; eventos repetidos incrementam `events_deduplicated_total` sem alterar métricas.
- **Eventos atrasados (*late events*):** se `occurredAt < lastEventAt`, o evento é marcado como `is_late_event = true` (`late_events_total++`) e a projeção determinística recalcula integralmente os fatos e *buckets* históricos afetados na data real da ocorrência (`bucket_date`).
- **Atualização periódica e reconciliação:**
  - *Bootstrap:* na inicialização do worker, se `analytics_sync_states` estiver vazio para tenants ativos, agenda `analytics.scheduled-sync`.
  - *Periódico:* a cada 5 minutos agenda `analytics.scheduled-sync` (`POST /api/v1/analytics/internal/sync-all`) e a cada hora agenda reconciliação automática (`POST /api/v1/analytics/internal/reconcile/:organizationId`) para cada organização ativa.

---

## 4. Domínios Integrados e Natureza dos Indicadores

Todos os indicadores distinguem explicitamente **Realizado (`REALIZED`)**, **Previsto (`FORECAST`)** e **Estimado (`ESTIMATED`)**:

| Domínio | Principais Indicadores | Origem Autoritativa |
|---|---|---|
| **Comercial** | Faturamento realizado, ticket médio, descontos, pipeline de pedidos, conversão de orçamentos, top clientes e produtos | `sales_orders`, `sales_order_items`, `quotations` |
| **CRM** | Pipeline aberto, pipeline ponderado (`ESTIMATED`), oportunidades ganhas, conversão de funil e de leads | `crm_leads`, `crm_opportunities`, `crm_pipeline_stages` |
| **Financeiro** | Contas a pagar/receber abertas (`FORECAST`), inadimplência, aging, categorias, centros de custo e fluxo de caixa realizado | `payables`, `receivables`, `finance_movements` |
| **Contabilidade** | Receita contábil, custos, despesas e débitos postados (`POSTED`) | `accounting_entries`, `accounting_entry_lines` |
| **Estoque** | Valor em estoque, qtd disponível/reservada/bloqueada, rupturas, giro e cobertura estimada em dias (`ESTIMATED`) | `stock_balances`, `stock_movements` |
| **Compras** | Compras recebidas (`REALIZED`), em aberto (`FORECAST`) e qualidade/rejeições de fornecedores | `purchase_orders`, `goods_receipts` |
| **Produção** | Planejado vs realizado, eficiência, perdas/rejeições, horas apontadas, consumo de materiais e custo real vs planejado | `production_orders`, `production_reports`, `production_material_issues` |
| **Logística** | Entregas concluídas, OTD (% no prazo), ocorrências, desempenho por transportadora e frete realizado/previsto | `logistics_loads`, `proofs_of_delivery`, `logistics_occurrences` |
| **Projetos e Contratos** | Progresso médio (`ESTIMATED`), orçamento planejado vs realizado, horas aprovadas, carteira contratual ativa e obrigações pendentes | `projects`, `project_budgets`, `project_timesheets`, `contracts`, `contract_obligations` |
| **RH (Sem PII)** | Quadro ativo, distribuição por departamento, dias de ausência aprovados, vagas abertas, candidatos e competências | `hr_employees` (somente colunas não pessoais), `hr_leave_requests`, `hr_job_openings`, `hr_candidates`, `hr_competency_assessments` |
| **Fiscal** | Documentos autorizados vs preparados, débitos/créditos apurados, saldo líquido e divergências abertas | `fiscal_documents`, `fiscal_apurations`, `fiscal_divergences` |

---

## 5. Segurança, Multi-tenancy e Privacidade

- **Isolamento por tenant:** todas as consultas filtram por `organizationId` do `AuthContext`; escopos `companyId` e `branchId` são validados previamente na organização (`404` em caso de referência cruzada).
- **RBAC granular e dupla verificação:**
  - Endpoints de BI exigem `analytics.dashboard.read` e a permissão específica do domínio (`analytics.<domínio>.read`). No Dashboard Executivo, domínios sem permissão são omitidos.
  - **Drill-down (`GET /analytics/drilldown`) e Exportação CSV (`GET /analytics/export`)** exigem **simultaneamente** a permissão analítica (`analytics.<domínio>.read` / `analytics.exports.run`) **e** ao menos uma permissão de leitura do domínio operacional de origem (`sales_orders.read`, `payables.read`, `hr.employees.read`, etc.).
- **Proteção de dados pessoais e salariais (RH):** `AnalyticsProjectionService` nunca seleciona nem grava `fullName`, `documentCpf`, `email`, `phone`, `birthDate` ou `baseSalary` nas tabelas `analytics_*`. Drill-downs e exportações registram evento em `audit_logs`.
