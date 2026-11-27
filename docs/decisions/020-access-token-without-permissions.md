# ADR 020 — Access token sem lista de permissões

## Status

Aceito (Execução 05)

## Contexto

O cookie `core_access` embutia o array completo de `PermissionCode` no JWT. Com o domínio de produção/MRP, o admin passou a carregar dezenas de permissões e o token ultrapassou ~4 KB — limite prático de cookies em navegadores. O cookie era descartado silenciosamente e a UI autenticava parcialmente (`/auth/me` via refresh/contexto) enquanto GETs protegidos retornavam `401 Authentication required`.

## Decisão

1. O JWT de acesso carrega apenas identidade e contexto (`sub`, `sid`, `email`, `name`, `org`, `company`, `branch`).
2. Em `validateAccessToken`, as permissões são resolvidas no servidor via `AuthorizationService.resolvePermissions`, alinhadas à sessão ativa.
3. A resposta de login/`me` continua expondo `user.permissions` para a UI (RBAC de navegação), sem depender do cookie.

## Consequências

- Cookies cabem no limite do browser; E2E e login voltam a ser estáveis.
- Cada request autenticado resolve RBAC no banco (aceitável nesta fase; cache por `sid` pode ser adicionado depois).
- Tokens antigos com `perms` continuam válidos: o campo é ignorado em favor da resolução server-side.
