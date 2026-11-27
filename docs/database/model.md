# Modelo de dados inicial

## Entidades principais

- `organizations`, `companies`, `branches`
- `users`, memberships (org/company/branch)
- `permissions`, `roles`, `role_permissions`, `user_roles`
- `sessions`, `access_logs`
- `audit_logs`
- `settings` (escopo explícito)
- `stored_files`
- `outbox_events`

## Regras

- UUIDs
- Soft delete (`deleted_at`) em entidades empresariais
- Timestamps `timestamptz`
- Unicidade de CNPJ **por organização**
- Unicidade de código de filial **por empresa**
- Índices por tenant/status
- Dinheiro futuro: usar `Decimal`/`NUMERIC` — nunca float

## Migrações

Prisma Migrate em `apps/api/prisma/migrations`.
