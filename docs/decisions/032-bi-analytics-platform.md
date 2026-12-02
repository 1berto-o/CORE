# ADR 032: Plataforma de BI e Analytics Desacoplada no Monólito Modular

## Status

Aceito — Execução 14.

## Contexto

O CORE consolidou 12 domínios operacionais com Outbox transacional, BullMQ e PostgreSQL. Para entregar inteligência gerencial (indicadores executivos, séries comparativas, análises setoriais, relatórios paginados e exportações), precisamos evitar dois extremos prejudiciais:

1. **Consultas analíticas pesadas diretamente sobre tabelas transacionais a cada abertura de dashboard**, o que degradaria o OLTP operacional sob concorrência.
2. **Criação prematura de um data warehouse distribuído externo** (ex.: ClickHouse, Spark ou microsserviços independentes), adicionando custo operacional sem necessidade imediata no estágio atual do produto.

## Decisão

1. **Data Mart Analítico no PostgreSQL com isolamento lógico (`analytics_*`):**
   - Criar tabelas dedicadas `analytics_domain_facts`, `analytics_daily_metrics`, `analytics_sync_states`, `analytics_processed_events`, `analytics_job_runs`, `analytics_reconciliation_logs` e `analytics_model_versions`.
   - Todas as APIs de consulta (`/api/v1/analytics/executive`, `/domains/:domain`, `/reports`, `/drilldown`, `/export`) consultam exclusivamente `analytics_*`, nunca varrendo tabelas OLTP na leitura.
2. **Processamento assíncrono em fila dedicada (`QUEUE_NAMES.ANALYTICS`):**
   - O worker publica eventos de domínio na fila `analytics` em bloco `try/catch` *non-blocking*: falhas na fila ou no processamento analítico jamais impedem vendas, compras, estoque, pagamentos ou obrigações fiscais.
   - Autenticação worker-to-API via HMAC-SHA256 (`WORKER_INTERNAL_SECRET`).
3. **Consistência determinística, idempotência e reconciliação:**
   - Projeções por `(organizationId, domain)` serializadas com *advisory lock* (`pg_advisory_xact_lock`) e deduplicação via chave única `(organization_id, projection_key, source_event_key)`.
   - Eventos atrasados (`occurredAt < lastEventAt`) são sinalizados e reprocessam o domínio de forma determinística na data original da ocorrência (`bucket_date`).
   - Reconciliação periódica e sob demanda compara somatórios transacionais autoritativos com `analytics_daily_metrics`, suportando reparo automático (`autoFix`).
4. **Privacidade por construção e RBAC em duas camadas:**
   - Projeções de RH excluem estritamente nome civil, CPF, e-mail, telefone, data de nascimento e `baseSalary`.
   - Acesso ao Dashboard Executivo não implica acesso a registros detalhados: `drilldown` e `export` validam tanto `analytics.*` quanto as permissões de leitura do módulo de origem e registram trilha de auditoria.

## Consequências

- **Positivas:** respostas rápidas em leitura analítica, zero impacto em latência OLTP, tolerância a falhas e eventos duplicados/atrasados, contratos limpos que permitem mover `analytics_*` para réplica de leitura ou banco colunar dedicado no futuro sem quebrar APIs nem UI.
- **Limitações conhecidas:** métricas possuem defasagem eventual até a conclusão do job incremental/periódico (visível via `dataLagSeconds` e `lastSyncedAt` na UI); reconstruções de domínios com altíssimo volume no futuro exigirão particionamento incremental por data em vez de substituição completa do domínio.
