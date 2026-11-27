# Autenticação e autorização

## Autenticação

- Hash de senha: **Argon2id**
- Access token JWT curto em cookie HttpOnly `core_access`
- Refresh token JWT em cookie HttpOnly `core_refresh`, com **hash SHA-256** persistido
- Rotação de refresh + detecção de reuso (revoga todas as sessões do usuário)
- Cookie CSRF legível `core_csrf` + header `x-csrf-token`
- SameSite=Lax (dev), Secure configurável
- Lockout após N tentativas falhas
- Respostas de login uniformes (anti-enumeração)
- Recuperação de senha: gera token hasheado (e-mail futuro)

Tokens **não** são armazenados em `localStorage`.

## Autorização (RBAC)

Permissões granulares `módulo.ação` (ex.: `companies.create`).

Papéis:

- Associados ao usuário com escopo org / empresa / filial
- Papéis de sistema protegidos contra edição
- Impede atribuição de permissões que o ator não possui (anti-escalada)

Guards: `JwtAuthGuard`, `PermissionsGuard`, `CsrfGuard`.
