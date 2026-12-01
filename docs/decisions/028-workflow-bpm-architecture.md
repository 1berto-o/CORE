# ADR 028 — Arquitetura Transversal de BPM e Workflows (`WorkflowModule`)

- **Status**: Aceito
- **Data**: 2026-12-01

## Contexto
O CORE ERP possui múltiplos domínios maduros (Compras, Financeiro, RH, Contratos, Projetos, Produção, Logística, CRM), cada um com suas próprias entidades, regras de validação, invariantes e máquinas de estado. Surgiu a necessidade de uma camada transversal para modelar, versionar, executar e auditar processos empresariais com aprovações humanas, decisões condicionais, paralelismo, SLAs e notificações internas.

## Decisão
1. **Separação Orquestração vs. Domínio**: o `WorkflowModule` atua exclusivamente como orquestrador. Alterações de estado nos módulos de negócio são delegadas aos respectivos serviços públicos (`PurchasingService`, `HrService`, `ContractsService`, `ProjectsService`, `FinanceService`) através de uma whitelist explícita (`WorkflowIntegrationsService`) com validação de permissão do ator. O BPM nunca escreve diretamente nas tabelas de outros domínios para contornar regras de negócio.
2. **PostgreSQL como Fonte da Verdade**: definições versionadas (`WorkflowDefinition`, `WorkflowVersion`, `WorkflowNode`, `WorkflowTransition`), instâncias (`WorkflowInstance`), tokens (`WorkflowToken`), tarefas (`WorkflowTask`), aprovações (`WorkflowApproval`) e timers (`WorkflowTimer`) são persistidos de forma transacional no PostgreSQL. Redis/BullMQ atua apenas para execução assíncrona e agendamento, com varredura periódica de recuperação no worker sobre os registros persistidos no PostgreSQL.
3. **Versionamento Imutável**: após publicação (`PUBLISHED`), uma versão não pode ser editada; alterações criam nova versão `DRAFT`, preservando instâncias antigas na versão original.
4. **Avaliação Segura de Condições**: uso de parser declarativo próprio e objetos estruturados (`workflow-expression.ts`), proibindo `eval`, `Function`, scripts SQL ou endpoints arbitrários.
5. **Editor Visual Nativo React/SVG**: implementado componente interativo em React + SVG (`WorkflowVisualEditor.tsx`) para evitar conflitos de peer-dependency com React 19 mantendo arraste de nós, conexão visual, inspeção de propriedades e destaque de erros do backend.
6. **Segregação de Funções e Concorrência**: `preventSelfApproval` impede que o iniciador aprove a própria solicitação quando habilitado na versão; locks `FOR UPDATE` e controle otimista (`version`) previnem conclusões simultâneas e condições de corrida em joins paralelos.

## Consequências
- Integrações novas exigem registro explícito em `WorkflowIntegrationsService` com permissão declarada, garantindo segurança e rastreabilidade.
- O worker requer acesso à rede interna da API (`API_INTERNAL_URL`) com assinatura HMAC-SHA256 para acionar transições de `SERVICE_TASK` após disparo de timers, permanecendo resiliente com retentativas BullMQ e recuperação no banco caso a API reinicie.
