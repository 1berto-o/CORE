# Convenções de desenvolvimento

- TypeScript strict
- Controllers sem regra de negócio
- Permissões via `@RequirePermissions`
- Nunca confiar em `organizationId` enviado pelo cliente para autorização
- Seeds idempotentes
- Testes de isolamento multi-tenant obrigatórios para novos recursos tenant-scoped
- Commits e pushes apenas sob solicitação explícita do responsável
