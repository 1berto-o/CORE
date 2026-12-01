# Módulo BPM e Workflows (`WorkflowModule`)

## 1. Visão Arquitetural
O `WorkflowModule` implementa uma plataforma transversal de Business Process Management (BPM) e orquestração corporativa no CORE ERP, seguindo o padrão de monólito modular com fronteiras explícitas:

- **Orquestração vs. Domínio**: o BPM orquestra etapas, aprovações, prazos, decisões e notificações; os módulos de negócio (`PurchasingModule`, `HrModule`, `ContractsModule`, `ProjectsModule`, `FinanceModule`) mantêm suas próprias regras, validações, máquinas de estado e persistência. O BPM nunca altera diretamente tabelas de outros domínios — toda integração ocorre via `WorkflowIntegrationsService`, chamando serviços públicos do NestJS com validação de permissão do ator.
- **Persistência no PostgreSQL**: todo o estado de definições, versões, instâncias, tokens, tarefas, aprovações, timers, logs append-only, erros e notificações reside no PostgreSQL (fonte da verdade). O Redis/BullMQ atua apenas como executor assíncrono e agendador de timers/escalonamentos, com recuperação contínua a partir do banco.

## 2. Modelo de Dados e Versionamento Imutável
Entidades principais (`prisma/migrations/20261201210000_workflow_domain`):
- `WorkflowDefinition`: catálogo de processos por organização (`code` único por tenant, `category`, `businessModule`, `publishedVersionId`).
- `WorkflowVersion`: versões numeradas (`DRAFT`, `PUBLISHED`, `ARCHIVED`), políticas (`preventSelfApproval`, `defaultSlaMinutes`, `escalationRoleCode`) e snapshot do grafo. Versões `PUBLISHED` e `ARCHIVED` são **imutáveis** (edições exigem nova versão em `DRAFT`).
- `WorkflowNode` & `WorkflowTransition`: nós e arestas relacionais da versão, com posições visuais (`posX`, `posY`), `configJson` e expressões declarativas (`conditionExpr`).
- `WorkflowInstance`: execução vinculada à `versionId` exata em que foi iniciada, com `number` (`WF-YYYY-XXXXXX`), `status` (`RUNNING`, `WAITING`, `COMPLETED`, `CANCELLED`, `FAILED`, `SUSPENDED`), `contextJson`, `versionLock` e `idempotencyKey`.
- `WorkflowToken`: posição de execução por caminho (suporte nativo a bifurcação e sincronização paralela).
- `WorkflowTask`, `WorkflowApproval`, `WorkflowTaskComment`: tarefas humanas (`WT-YYYY-XXXXXX`), controle otimista `version`, SLA (`dueAt`, `escalationAt`, `escalatedAt`), registro formal único de aprovação por tarefa (`taskId` único).
- `WorkflowTimer`: timers persistentes com `fireAt`, `status`, `attempts`, `lastError` e `idempotencyKey`.
- `WorkflowExecutionLog` & `WorkflowExecutionError`: histórico append-only de eventos e falhas observáveis.
- `WorkflowNotification`: caixa de notificações internas por usuário/organização.

## 3. Tipos de Nós Implementados
1. `START`: inicia a instância e gera tokens para as saídas.
2. `END`: encerra o caminho do token; quando não há tokens `ACTIVE` ou `WAITING` restantes, finaliza a instância como `COMPLETED`.
3. `USER_TASK`: cria tarefa humana atribuída a usuário específico, papel (`assigneeRoleCode`) ou iniciador (`INITIATOR`), com SLA e notificação.
4. `APPROVAL`: tarefa de decisão formal (`APPROVED`, `REJECTED`, `CHANGES_REQUESTED`) com justificativa obrigatória/opcional, registro em `WorkflowApproval` e bloqueio de autoaprovação (`preventSelfApproval`).
5. `EXCLUSIVE_GATEWAY`: avalia condições declarativas por ordem de prioridade/`isDefault` e segue exatamente 1 saída.
6. `PARALLEL_GATEWAY`: faz fork em múltiplos tokens (`outgoing >= 2`) ou join sincronizado (`incoming >= 2`) sob lock transacional (`FOR UPDATE`) na instância.
7. `TIMER`: persiste `WorkflowTimer` no PostgreSQL, emite Outbox `workflow.timer_scheduled` e suspende o token até o disparo pelo worker/sistema.
8. `SERVICE_TASK`: executa uma ação registrada no catálogo seguro (`WorkflowIntegrationsService`) verificando UUID de entrada e permissão real do domínio no `AuthContext`.
9. `NOTIFICATION`: envia notificação interna para usuário, papel ou iniciador.

## 4. Avaliador Seguro de Expressões (`workflow-expression.ts`)
- Parser recursivo próprio e avaliador estruturado (`{ all, any, not, field, op, value }`) **sem** `eval`, `new Function` ou execução de JS arbitrário.
- Operadores suportados: `==`, `!=`, `>`, `>=`, `<`, `<=`, `&&`, `||`, `!`, `in`, `contains`.
- Bloqueio explícito contra prototype pollution (`__proto__`, `constructor`, `prototype`), `;`, `=>`, `require`, `process` e chamadas de função.

## 5. Validação de Grafo (`workflow-validator.ts`)
Executada obrigatoriamente no backend antes de publicar (`POST /workflows/definitions/:id/versions/:versionId/publish`):
- Exatamente 1 `START` (sem entradas) e ao menos 1 `END` (sem saídas).
- Alcance a partir de `START` (sem nós órfãos) e alcance reverso até `END` (impede armadilhas sem saída).
- Proibição de auto-loops; validação de responsáveis em `USER_TASK`/`APPROVAL`; validação de `>=2` saídas e condições em `EXCLUSIVE_GATEWAY`; cardinalidade de `PARALLEL_GATEWAY`; validação de `actionKey` na whitelist de `SERVICE_TASK`; validação de destinatário em `NOTIFICATION` e configuração de `TIMER`.

## 6. Concorrência, Transações, Timers e Worker
- **Concorrência**: transações curtas por etapa com lock `SELECT ... FOR UPDATE` em `workflow_instances` / `workflow_tasks` e incremento de `version`/`versionLock`, impedindo conclusão dupla simultânea de tarefas ou condição de corrida em joins paralelos.
- **Worker BullMQ (`apps/worker/src/workflow-worker.ts`)**:
  - Consome a fila `workflow` (`QUEUE_NAMES.WORKFLOW`).
  - Ao publicar evento Outbox `workflow.timer_scheduled`, agenda job atrasado com `jobId` determinístico (`wf-timer-fire__<timerId>`).
  - Executa varredura de recuperação a cada 5s no PostgreSQL buscando `WorkflowTimer` vencidos (`PENDING`, `fireAt <= now`) e `WorkflowTask` vencidas para escalonamento (`escalationAt <= now`, `escalatedAt IS NULL`).
  - Comunica-se com a API (`POST /api/v1/workflows/internal/timers/:id/fire` e `/internal/escalations/run`) usando assinatura HMAC-SHA256 com timestamp (`timingSafeEqual`), garantindo que `SERVICE_TASK` execute pelos serviços de domínio reais mesmo após disparo assíncrono de timer.

## 7. Integrações Reais Registradas
- **Compras**: `purchasing.approve_order`, `purchasing.cancel_order` (`PurchasingService`).
- **RH**: `hr.approve_leave`, `hr.reject_leave` (`HrService`).
- **Contratos**: `contracts.approve_contract`, `contracts.activate_contract`, `contracts.approve_amendment`, `contracts.reject_amendment` (`ContractsService`).
- **Projetos**: `projects.approve_change_request`, `projects.reject_change_request`, `projects.approve_project` (`ProjectsService`).
- **Financeiro**: `finance.reverse_settlement`, `finance.recognize_payable_receipt`, `finance.recognize_receivable_shipment` (`FinanceService`, `FinanceRecognitionService`, com verificação explícita de tenant).

## 8. RBAC e Segurança
Permissões granulares em `@core/contracts` (`workflow.dashboard.read`, `workflow.definitions.read/create/update/publish`, `workflow.instances.read/start/cancel/suspend`, `workflow.tasks.read/claim/complete/delegate`, `workflow.approvals.decide`, `workflow.notifications.read`, `workflow.reports.read`, `workflow.admin`). Todas as consultas e mutações filtram `organizationId` do contexto autenticado.

## 9. Exemplo de Fluxo End-to-End (Aprovação de Compra)
`START` -> `APPROVAL (Aprovação do Gestor)` -> `EXCLUSIVE_GATEWAY (approved == true)` -> `SERVICE_TASK (purchasing.approve_order)` -> `NOTIFICATION (Notificar Aprovação)` -> `END` (com ramo padrão `NOTIFICATION (Notificar Rejeição)` -> `END`).
