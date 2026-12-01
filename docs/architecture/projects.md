# Gestão de Projetos (Execução 08)

## Escopo

Módulo de Project Management no monólito modular CORE:

- Portfólios e programas (hierarquia opcional)
- Ciclo de vida controlado do projeto
- EAP/WBS hierárquica (fases, pacotes, entregáveis)
- Tarefas com dependências FS/SS/FF/SF e proteção contra ciclos
- Marcos, entregáveis e cronograma
- Alocação de recursos (usuários existentes)
- Timesheets com submissão e aprovação
- Orçamento e revisões (planejamento ≠ ledger)
- Riscos, problemas e solicitações de mudança
- Dashboard e indicadores reais

Fora de escopo: motor de scheduling crítico avançado, RH, BPM genérico, IA.

## Progresso do projeto

`percentComplete` = média do `percentComplete` das tarefas não canceladas.

Se não houver tarefas e o status for `COMPLETED`, o progresso é 100%; caso contrário, o valor atual é preservado.

## Máquina de estados

Definida em `@core/contracts` como `PROJECT_TRANSITIONS` e `PROJECT_TASK_TRANSITIONS` / `TIMESHEET_TRANSITIONS`.

## Numeração

`PROJECT` → `PRJ`, `PROJECT_TASK` → `TSK`.

## Integrações

| Domínio | Uso |
|---------|-----|
| Usuários | Owner, sponsor, assignee, apontamentos |
| CostCenter | Orçamento / projeto (opcional) |
| BusinessPartner | Cliente associado opcional |
| Contratos | Via `ProjectContractLink` (sem import Nest circular) |
| Financeiro | Orçamento é planejamento; custos realizados só quando informados nas linhas |
| RBAC | `projects.*` |
| Outbox/Audit | Criação, início, conclusão, marcos, orçamento, timesheet aprovado |

## Endpoints principais

`/api/v1/projects/*` — dashboard, portfolios, programs, projects, wbs, tasks, milestones, deliverables, resources, timesheets, budgets, risks, issues, changes, schedule, reports.

## Operação

Seed de permissões/demo: `pnpm db:seed` (local) ou `docker compose exec api pnpm --filter @core/api prisma:seed` (container). Ver `docs/development/install.md`.
