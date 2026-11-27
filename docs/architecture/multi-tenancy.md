# Estratégia multi-tenant

## Modelo

- **Organization (Tenant)**: cliente da plataforma.
- **Company**: pessoa jurídica do tenant.
- **Branch**: filial/unidade da empresa.

Hierarquia: `Organization 1—* Company 1—* Branch`.

## Isolamento

1. **Contexto autenticado**: `organizationId` / `companyId` / `branchId` vêm do JWT/sessão, não de IDs livres do cliente.
2. **Memberships**: `organization_memberships`, `company_memberships`, `branch_memberships`.
3. **Queries**: todo acesso a dados empresariais filtra por `organizationId` do contexto.
4. **Troca de contexto**: endpoint `POST /auth/switch-context` revalida memberships e rotaciona sessão.

## PostgreSQL RLS

Nesta fundação, a autorização principal está na aplicação. RLS é **camada adicional recomendada** para produção endurecida:

```sql
-- Exemplo (não aplicado automaticamente nesta execução)
ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON companies
  USING (organization_id = current_setting('app.current_org')::uuid);
```

A aplicação definiria `SET LOCAL app.current_org = ...` por transação. RLS **não substitui** guards/RBAC.

## Testes anti-vazamento

Suite `security.integration.spec.ts` cobre leitura cruzada entre tenants ACME e Beta.
