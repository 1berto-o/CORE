# Recursos Humanos (Execução 09)

## Escopo

Módulo `HrModule` no monólito modular CORE:

- Estrutura organizacional (departamentos, cargos, posições, jornadas)
- Colaboradores distintos de usuários de acesso
- Movimentações e histórico temporal
- Ausências/férias com aprovação e anti-sobreposição
- Competências, avaliações e planos de desenvolvimento
- Recrutamento (requisição → vaga → candidato → conversão)
- Alocação em projetos (sem segundo timesheet)
- Integração com CostCenter sem lançar ledger
- Dashboard e relatórios reais

Fora de escopo: folha, eSocial, ponto eletrônico completo, plataformas externas de emprego, IA.

## Separação de identidades

| Conceito | Entidade |
|----------|----------|
| Acesso ao sistema | `User` (+ memberships) |
| Pessoa/colaborador | `HrEmployee` (opcional `userId`) |
| Vínculo/lotação | campos + `HrEmployeeMovement` |
| Alocação em projeto | `HrEmployeeProjectAllocation` (+ opcional `ProjectResourceAllocation` se houver user) |

## Máquinas de estado

`HR_EMPLOYMENT_TRANSITIONS`, `HR_LEAVE_TRANSITIONS`, `HR_REQUISITION_TRANSITIONS`, `HR_CANDIDATE_TRANSITIONS` em `@core/contracts`.

## Dados sensíveis

- Listagens omitem `baseSalary`, CPF e endereço.
- Compensação exige `hr.employees.compensation.read`.
- Documentos pessoais exigem permissões `hr.employees.documents.*`.
- Auditoria/outbox não registram CPF/salário em claro.

## Integrações

| Módulo | Uso |
|--------|-----|
| Projects | Alocações; timesheets permanecem no módulo Projects |
| Finance | Somente CostCenter; sem AP/AR automático |
| Files | Anexos via `StoredFile` |
| RBAC / Audit / Outbox | padrão CORE |

## Numeração

`HR_EMPLOYEE`→COL, `HR_LEAVE`→AUS, `HR_REQUISITION`→VAG, `HR_CANDIDATE`→CND.

## Endpoints

`/api/v1/hr/*`
