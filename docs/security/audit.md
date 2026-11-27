# Auditoria

## O que é registrado

Usuário, tenant, empresa/filial (quando houver), ação, recurso, ID, timestamp, IP, requestId, resultado e mudanças sanitizadas.

## Proteção de dados

`sanitizeAuditChanges` remove senhas, tokens e segredos antes da persistência.

## Imutabilidade

- Sem endpoints de update/delete de audit logs na API administrativa
- Tabela `audit_logs` sem fluxos de edição na UI
- Em produção, recomenda-se usuário DB somente-insert para a role da API nesta tabela e retenção/arquivamento offline

Limite atual: DBA com acesso direto ao PostgreSQL ainda pode alterar linhas — mitigar com políticas de banco e WORM storage na evolução.
