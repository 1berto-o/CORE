# CRM (Execução 07)

## Escopo

Módulo CRM integrado ao ecossistema CORE:

- Leads com qualificação e conversão em `BusinessPartner`
- Pipelines e estágios com probabilidade de ganho
- Oportunidades com itens de catálogo, histórico de estágio e motivos win/loss
- Atividades (tarefas, ligações, reuniões, etc.)
- Equipes comerciais e motivos de fechamento
- Timeline append-only por lead, oportunidade ou parceiro
- Relatórios agregados (valor aberto, ponderado, por estágio, atividades atrasadas)
- Conversão de oportunidade ganha em orçamento via `QuotationsService`

Fora de escopo nesta execução: IA, microsserviços, e-mail/calendário externos.

## Entidades principais

`CrmTag`, `CrmLead`, `CrmLeadQualification`, `CrmSalesPipeline`, `CrmPipelineStage`, `CrmCloseReason`, `CrmTeam`, `CrmTeamMember`, `CrmOpportunity`, `CrmOpportunityItem`, `CrmOpportunityStageHistory`, `CrmActivity`, `CrmTimelineEvent`.

## Máquinas de estado

Definidas em `@core/contracts`:

- `LEAD_TRANSITIONS`
- `OPPORTUNITY_TRANSITIONS`
- `ACTIVITY_TRANSITIONS`

## Numeração de documentos

`DocumentNumberService`: `CRM_LEAD` (LD), `CRM_OPPORTUNITY` (OP), `CRM_ACTIVITY` (AT).

## Integrações

| Domínio | Uso |
|---------|-----|
| Parceiros | Conversão de lead → cliente (`isCustomer`) |
| Comercial | `convert-to-quotation` cria `Quotation` DRAFT com itens da oportunidade |
| RBAC | Permissões `crm.*` granulares |
| Audit / Outbox | Ações-chave (criação, qualificação, conversão, win/lose, cotação) |
| Admin | Escopo por `organizationId`; `companyId` via contexto ou DTO validado |

## Eventos Outbox

`crm.lead_created`, `crm.lead_qualified`, `crm.lead_converted`, `crm.opportunity_created`, `crm.opportunity_stage_changed`, `crm.opportunity_won`, `crm.opportunity_lost`, `crm.activity_completed`, `crm.opportunity_converted_to_sale`.

Fila worker: `QUEUE_NAMES.CRM`.

## API (prefixo `api/v1`)

| Área | Rotas |
|------|-------|
| Dashboard | `GET /crm/dashboard` |
| Leads | `GET/POST /crm/leads`, `GET/PATCH /crm/leads/:id`, `POST .../qualify|assign|convert-partner|archive` |
| Pipeline | `GET/POST /crm/pipelines`, `POST .../stages`, `PATCH /crm/pipeline-stages/:id`, `POST .../activate-default` |
| Oportunidades | CRUD + `move-stage`, `assign`, `win`, `lose`, `convert-to-quotation` |
| Atividades | `GET/POST /crm/activities`, `PATCH /crm/activities/:id`, `complete`, `cancel` |
| Equipes | `GET/POST /crm/teams`, membros |
| Motivos | `GET/POST /crm/close-reasons` |
| Timeline | `GET /crm/timeline?entityType&entityId` |
| Relatórios | `GET /crm/reports/summary` |

## Seed

Organizações demo A/B recebem pipeline padrão (Prospecção → Ganho/Perdido) e motivos WIN/LOSS. Permissões CRM entram via `ALL_PERMISSIONS`.

## UI (console web)

Rotas React (`apps/web`), protegidas por sessão e permissões `crm.*`:

| Rota | Tela |
|------|------|
| `/crm` | Dashboard (KPIs `GET /crm/dashboard`) |
| `/crm/leads` | Listagem e criação de leads |
| `/crm/leads/:id` | Detalhe, qualificar, atribuir, converter cliente, arquivar, timeline |
| `/crm/pipeline` | Kanban por estágio, mover oportunidade, criar oportunidade |
| `/crm/opportunities` | Listagem de oportunidades |
| `/crm/opportunities/:id` | Mover, ganhar, perder, converter orçamento, atividades, timeline |
| `/crm/activities` | Listagem, criar, concluir, cancelar; filtro status/atrasadas |
| `/crm/teams` | Equipes e membros |
| `/crm/close-reasons` | Motivos WIN/LOSS |
| `/crm/reports` | Resumo `GET /crm/reports/summary` |

Navegação: seção **CRM** na sidebar (`AppLayout`). E2E: `apps/web/e2e/crm-ui.spec.ts`.

## Interface web

| Rota | Função |
|------|--------|
| `/crm` | Dashboard |
| `/crm/leads`, `/crm/leads/:id` | Leads + qualificação/conversão |
| `/crm/pipeline` | Kanban com move-stage |
| `/crm/opportunities`, `/crm/opportunities/:id` | Lista/detalhe, win/lose, cotação |
| `/crm/activities` | Atividades |
| `/crm/teams` | Equipes |
| `/crm/close-reasons` | Motivos |
| `/crm/reports` | Relatórios reais |

Ações da UI respeitam RBAC; o backend valida estados e multi-tenant.
