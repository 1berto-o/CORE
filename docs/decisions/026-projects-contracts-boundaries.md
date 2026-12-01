# ADR 026 — Fronteiras entre Projetos e Contratos

## Status

Aceito (Execução 08)

## Contexto

Projetos e Contratos precisam se integrar (contrato que origina projeto, obrigações × entregáveis) sem criar microsserviços nem dependência circular Nest entre módulos.

## Decisão

1. Dois módulos Nest independentes: `ProjectsModule` e `ContractsModule`.
2. Nenhum importa o outro.
3. Associação N:N via tabela `project_contract_links` acessada por Prisma em ambos.
4. Vínculo obrigação → entregável via FK opcional `project_deliverable_id` no lado do contrato.
5. Partes contratuais usam `BusinessPartner` existente.
6. Documentos usam `StoredFile` existente (metadados/versão no banco).
7. Orçamento de projeto e parcelas contratuais **não** postam no ledger automaticamente.

## Consequências

- Integração explícita e auditável sem acoplamento de compilação.
- Extensões futuras (reconhecimento financeiro de parcelas) podem consumir outbox sem reescrever os módulos.
