# Arquitetura geral

CORE adota um **monólito modular** com segregação pragmática inspirada em DDD/Clean Architecture.

## Apps

- **api**: borda HTTP NestJS. Controllers finos; regras em services; Prisma na infraestrutura.
- **worker**: consumo BullMQ + publicação do transactional outbox.
- **web**: SPA administrativa React (Vite + Tailwind).

## Pacotes

- `@core/contracts`: permissões, eventos, filas e tipos compartilhados.
- `@core/tsconfig`, `@core/eslint-config`, `@core/config`: tooling.

## Fronteiras de módulo (API)

Cada módulo administrativo (`organizations`, `companies`, `branches`, `users`, `roles`, `settings`, `audit`, `files`, `dashboard`) possui controller + service. Comunicação entre módulos via serviços Nest injetáveis e contratos explícitos (`@core/contracts`), sem acesso cruzado a repositórios internos de outro bounded context além do Prisma compartilhado nesta fase fundacional.

## Fluxo de uma requisição autenticada

1. Cookie HttpOnly `core_access` (ou Bearer) → `JwtAuthGuard`
2. Sessão validada no banco (revogação/expiração)
3. `PermissionsGuard` avalia metadados `@RequirePermissions`
4. `CsrfGuard` valida header `x-csrf-token` em mutações
5. Service aplica escopo `organizationId` do contexto autenticado
6. Auditoria + outbox em operações críticas

## Evolução

Novos módulos de negócio (CRM, estoque, financeiro…) devem seguir o mesmo padrão de pasta/módulo Nest, sem extrair microsserviços até haver necessidade operacional comprovada.
