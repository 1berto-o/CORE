# CORE

ERP horizontal, modular, multiempresa e extensível.

Esta execução entrega a **fundação empresarial**: identidade, multi-tenancy, RBAC, organizações/empresas/filiais, auditoria, arquivos (MinIO), outbox/worker e console administrativo.

## Stack

| Componente | Versão |
|---|---|
| Node.js | 20.x |
| pnpm | 9.15.0 |
| NestJS | 11.2.x |
| Prisma | 6.19.x |
| PostgreSQL | 16 |
| Redis | 7 |
| BullMQ | 5.34.x |
| MinIO | 2025-04 |
| React | 19 |
| Vite | 6 |
| Tailwind CSS | 3.4 |
| Jest / Supertest / Playwright | — |

## Estrutura

```
apps/api        API NestJS (monólito modular)
apps/web        Console administrativo React
apps/worker     Worker BullMQ (outbox + jobs)
packages/contracts  Contratos compartilhados
infrastructure      Docker, nginx, scripts
docs                Arquitetura, ADRs, operações
```

## Início rápido (desenvolvimento)

```bash
# 1. Ambiente
cp .env.example .env
export PATH="$HOME/.local/bin:$PATH"   # se pnpm estiver no prefixo local

# 2. Infraestrutura
pnpm infra:up
# ou: ./infrastructure/scripts/dev-up.sh

# 3. Dependências + banco
pnpm install
pnpm db:generate
pnpm --filter @core/api exec prisma migrate dev --name init
pnpm db:bootstrap
# Opcional (somente dados de demonstração locais):
pnpm db:seed

# 4. Aplicações
pnpm dev
```

| Serviço | URL |
|---|---|
| Web | http://localhost:5173 |
| API | http://localhost:3000/api/v1 |
| OpenAPI | http://localhost:3000/api/docs |
| Object storage (S3Mock) | http://localhost:9000 |
| PostgreSQL | localhost:5432 |
| Redis | localhost:6379 |

### Credenciais de demonstração (somente desenvolvimento)

| Usuário | Senha | Perfil |
|---|---|---|
| `platform@core.local` | `CoreAdmin!2024` | Admin Global da Plataforma (Control Plane) |
| `admin@core.local` | `CoreAdmin!2024` | Admin da organização ACME |
| `empresa@core.local` | `CoreAdmin!2024` | Admin de empresa |
| `viewer@core.local` | `CoreAdmin!2024` | Somente leitura |
| `admin@beta.local` | `CoreAdmin!2024` | Admin do tenant isolado Beta |

## Testes

```bash
pnpm test:api          # unitários + integração (requer Postgres)
pnpm test:e2e          # Playwright (requer API + Web)
```

## Documentação

- [Arquitetura](docs/architecture/overview.md)
- [Assets e Identidade Visual](docs/architecture/assets.md)
- [Multi-tenancy](docs/architecture/multi-tenancy.md)
- [Autenticação e autorização](docs/security/auth.md)
- [Modelo de dados](docs/database/model.md)
- [Operações](docs/operations/runbook.md)
- [ADRs](docs/decisions/)

## Docker Compose completo

```bash
pnpm docker:up     # sobe postgres, redis, minio, api, worker, web
pnpm docker:logs
pnpm docker:down
```

## Produção e MRP (Execução 05)

Engenharia de produto (BOM multinível, roteiros, centros de trabalho), ordens de produção com apontamentos e consumo via ledger de estoque, custeio operacional e MRP com sugestões aprováveis. Layout com sidebar de scroll independente e login com identidade visual padronizada em `/assets/brand/` (`docs/architecture/assets.md`).

## Contabilidade e Razão Geral (Execução 11)

Escrituração contábil oficial em partidas dobradas (`AccountingModule`), separada do ledger financeiro operacional: plano de contas hierárquico sintético/analítico, exercícios fiscais e períodos com fechamento e reabertura auditada, diários contábeis, lançamentos com imutabilidade pós-contabilização, estornos rastreáveis (`EST-...`), saldos materializados com conferência/reconstrução transacional, motor configurável de regras de contabilização automática via Outbox + worker BullMQ (`inventory`, `finance`, `purchasing`, `sales`, `production`, `logistics`, `contracts`, `projects`, `hr`), apuração de resultado/encerramento anual (`ARE` -> `ENC-...`) e demonstrações contábeis (Diário Geral, Razão Analítico, Balancete, Balanço Patrimonial, DRE e Dimensões). Docs: `docs/architecture/accounting.md`, ADR 029. Telas em `/accounting/*`.

## BI e Analytics (Execução 14)

Plataforma analítica integrada aos 12 domínios do CORE (`AnalyticsModule`) com separação estrutural entre OLTP e leitura gerencial: projeções assíncronas via Outbox + fila dedicada BullMQ (`QUEUE_NAMES.ANALYTICS`), data marts em PostgreSQL (`analytics_domain_facts`, `analytics_daily_metrics`), versionamento de modelos (`analytics_model_versions`), idempotência e deduplicação de eventos (`analytics_processed_events`), tratamento de eventos atrasados, reconciliação transacional com reparo automático (`analytics_reconciliation_logs`), classificação explícita de valores (`Realizado`, `Previsto`, `Estimado`), isolamento estrito multi-tenant, RBAC com dupla validação (permissão analítica + permissão do domínio de origem no drill-down/exportação CSV auditada) e proteção estrita contra cópia de PII/salários do RH. Docs: `docs/architecture/analytics.md`, ADR 032. Telas em `/analytics/*`.

## Control Plane, Licenciamento e Provisionamento (Execução 15)

Fundação do **CORE Control Plane** (`ControlPlaneModule`) desacoplada do Data Plane dentro do monólito modular: catálogo persistente dos 16 módulos reais do CORE com validação anti-ciclo DAG de dependências, planos e pacotes com integridade contratual, assinaturas por organização com ciclo de estados (`DRAFT`, `TRIAL`, `ACTIVE`, `SUSPENDED`, `EXPIRED`, `CANCELLED`), avaliação cumulativa de **Entitlement (`ModuleEntitlementGuard`) + RBAC (`PermissionsGuard`)** e limites mensuráveis (`users`, `companies`, `branches`, `integrationApps`) com cache controlado e invalidação imediata, separação estrita entre `PlatformAdmin` (`platform@core.local`) e `ORG_ADMIN`, licenciamento criptográfico HMAC-SHA256 com tolerância offline (`GRACE_PERIOD`) e detecção de adulteração para implantações **SaaS Multi-tenant** e **Enterprise Dedicated**, e ciclo idempotente de provisionamento de instalações com interfaces de extensão futura para billing e infraestrutura cloud (`BillingProviderAdapter`, `InfrastructureProvisionerAdapter`). Docs: `docs/architecture/control-plane.md`, ADR 033. Telas em `/control-plane/*` e `/subscription`.

## Plataforma de Integrações, Ecossistema e Consolidação Visual (Execuções 13 e 13.1)

Fundação de integração M2M e ecossistema (`IntegrationsModule`) preservando o monólito modular e isolamento multi-tenant: aplicações integradas com credenciais isoladas (`OAuth 2.0 Client Credentials` com `INTEGRATION_TOKEN_SECRET` + `API Key` armazenada apenas via hash SHA-256), escopos granulares e rate limiting em janela deslizante atômica no Redis (Lua ZSET 60s + throttle em `/oauth/token`) sob `/api/v1/integrations/public/v1/*` (documentado no OpenAPI `/api/docs`), catálogo central versionado com 27 eventos de todos os domínios do CORE e proteção anti-exposição de campos sensíveis, entregas assíncronas de webhooks via Outbox + BullMQ com assinatura HMAC-SHA256, cifra AES-256-GCM dos segredos, proteção SSRF com DNS pinning no socket HTTP/HTTPS (A/AAAA completos, IPv4/IPv6 e IPv4-mapeado, bloqueio de proxy/redirecionamentos e revalidação por retry), backoff exponencial, DLQ, reprocessamento autorizado e recebimento inbound com proteção anti-replay/idempotência, além de conector demonstrável `INTERNAL_LOOPBACK_ECHO`. Na camada visual, adoção da fonte local **Inter**, sistema de tema `Claro / Escuro / Sistema` sem FOUC com variantes `-light.png` da marca, tokens CSS contrastados, padronização completa de inputs/botões e migração integral de todos os seletores para `<Select>` / `<FormSelect>` via portal. Docs: `docs/architecture/integrations.md`, `docs/architecture/assets.md`, ADR 031. Telas em `/integrations/*`.

## Gestão Fiscal e Tributária Brasileira (Execução 12)

Domínio fiscal versionado (`FiscalModule`) com tabelas oficiais (`NCM`, `CEST`, `CFOP`, `CST`, `CSOSN`, `ORIGIN`, `SERVICE_LC116`, `REFORM_CLASS_TRIB`), perfis fiscais de empresas e itens de catálogo, motor puro em `Decimal` (`ICMS`, `ICMS-ST`, `IPI`, `PIS`, `COFINS`, `ISS` e transição da Reforma Tributária `IBS`, `CBS`, `IS`), regras versionadas com preservação de snapshots históricos, preparação interna de documentos fiscais (`NF-e`, `NFC-e`, `NFS-e`, entradas e devoluções) explicitamente não transmitidos até integração homologada, períodos e apuração fiscal com geração idempotente de guias a pagar no Financeiro, contabilização opcional sem duplicidade, pré-validação preparatória SPED/EFD/ECD/ECF e reconciliação assíncrona via Outbox/BullMQ. Docs: `docs/architecture/fiscal.md`, ADR 030. Telas em `/fiscal/*`.

## BPM e Workflows (Execução 10)

Plataforma transversal de orquestração de processos empresariais (`WorkflowModule`) com versionamento imutável, editor visual interativo, parser seguro de expressões (sem `eval`), motor persistente em PostgreSQL com `FOR UPDATE` (nós `START`, `END`, `USER_TASK`, `APPROVAL`, `EXCLUSIVE_GATEWAY`, `PARALLEL_GATEWAY`, `TIMER`, `SERVICE_TASK`, `NOTIFICATION`), central de tarefas/aprovações com segregação de funções, SLA e escalonamento via BullMQ + recuperação em banco, notificações internas e integrações reais com Compras, RH, Contratos, Projetos e Financeiro. Docs: `docs/architecture/workflow.md`, ADR 028. Telas em `/workflow/*`.

## Recursos Humanos (Execução 09)

Gestão de colaboradores (separados de usuários de acesso), departamentos, cargos/posições, jornadas, movimentações, ausências/férias, competências, recrutamento com conversão de candidatos e alocações em projetos. Sem folha/eSocial nesta execução. Docs: `docs/architecture/hr.md`, ADR 027. Telas em `/hr/*`.

## Projetos e Contratos (Execução 08)

Gestão de projetos (portfólio, WBS, tarefas/dependências, cronograma, recursos, timesheets, orçamento, riscos/mudanças) e gestão de contratos (partes via BusinessPartner, obrigações, documentos MinIO, aditivos, renovação, previsão financeira sem postar ledger). Módulos Nest independentes ligados por `ProjectContractLink`. Docs: `docs/architecture/projects.md`, `docs/architecture/contracts.md`, ADR 026. Telas em `/projects/*` e `/contracts/*`.

## CRM (Execução 07)

Leads, pipelines, oportunidades, atividades, equipes, motivos de fechamento e relatórios integrados a parceiros comerciais e orçamentos. API em `docs/architecture/crm.md`; telas em `/crm/*` no console web.

## Logística e transporte (Execução 06)

Transportadoras, frota, tabelas/cotações de frete, cargas (consolidação de shipments), viagens/rotas, rastreamento append-only, POD, ocorrências e logística reversa via StockLedger, com reconhecimento financeiro de frete (AP) idempotente. A interface web cobre os fluxos operacionais (criar/planejar/executar/encerrar), não apenas listagens. Detalhes, permissões e limitações (ex.: transporte de entrada de compras) em `docs/architecture/logistics.md`.

## Financeiro operacional (Execução 04)

Contas a pagar/receber, parcelas, liquidações N:N (pagamentos/recebimentos/adiantamentos/estornos), contas financeiras (caixa/banco/carteira), transferências, ledger, conciliação manual, centros de custo, categorias e dashboards/relatórios (aging, fluxo).

Reconhecimento: **AP no recebimento confirmado**; **AR na expedição confirmada** (política substituível por faturamento). Ver `docs/architecture/finance.md` e ADRs 011–015.

## Estoque e compras (Execução 03)

Armazéns, saldos, reservas, transferências, inventários, pedidos de compra, recebimentos, separação e expedição — integrados aos pedidos de venda via reservas e outbox.

## Domínio comercial (Execução 02)

Clientes/fornecedores (cadastro compartilhado), produtos/serviços, categorias, unidades, tabelas de preço, condições de pagamento, orçamentos e pedidos de venda — com RBAC, auditoria, outbox e snapshots.

## Princípios

- Monólito modular (não microsserviços)
- Isolamento obrigatório por tenant no backend
- RBAC granular (`módulo.ação`)
- Segredos apenas via ambiente
- Sem uso de inteligência artificial no produto
