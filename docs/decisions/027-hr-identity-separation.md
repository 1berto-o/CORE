# ADR 027 — Separação User × Employee no RH

## Status

Aceito (Execução 09)

## Contexto

O CORE já possui identidade de acesso (`User`) e precisa de cadastro de colaboradores sem forçar login para toda pessoa.

## Decisão

1. `HrEmployee` é a entidade de pessoa/colaborador, com `userId` opcional.
2. Não transformar `User` em employee nem exigir usuário para admissão.
3. Candidatos convertidos geram `HrEmployee`; não criam usuário automaticamente.
4. Alocações RH referenciam `projectId` via Prisma sem import Nest de `ProjectsModule`.
5. Remuneração e documentos pessoais têm permissões dedicadas e não aparecem em listagens.

## Consequências

- Integração futura com folha/ponto pode apoiar-se em `HrEmployee` sem acoplar ao auth.
- Projetos continuam donos do timesheet.
