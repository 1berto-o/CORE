# ADR 031 — Plataforma de Integrações (Execução 13) e Consolidação Visual do CORE

- **Status:** Aceito
- **Data:** 2026-12-02

## Contexto

Com os domínios centrais do CORE já implantados (Admin, Comercial, Estoque/Compras, Financeiro, Produção, Logística, CRM, Projetos/Contratos, RH, BPM/Workflows, Contabilidade e Fiscal), tornou-se necessário:
1. Estabelecer uma fundação segura e versionada para integração com sistemas externos (APIs públicas, credenciais M2M, webhooks assinados com DLQ, catálogo central de eventos e conectores extensíveis), preservando o monólito modular e evitando infraestrutura distribuída prematura.
2. Resolver inconsistências acumuladas na interface do ERP: ausência de fonte tipográfica local padronizada, controles nativos heterogêneos (sobretudo `<select>` e campos de formulário), troca de tema sem opção `Sistema` nem proteção anti-FOUC e identidade visual incompatível com fundo claro.

## Decisões

### 1. Autenticação M2M: OAuth 2.0 Client Credentials + API Key por Aplicação (sem IdP OAuth completo)
- Optou-se por implementar **OAuth 2.0 Client Credentials** (`POST /api/v1/integrations/oauth/token`) emitindo JWT curto assinado com segredo exclusivo (`INTEGRATION_TOKEN_SECRET`, `typ: 'integration_access'`) em conjunto com autenticação direta via `X-Core-Client-Id` / `X-Core-Client-Secret` (ou `ApiKey`).
- Não foi implementado servidor OAuth completo com Authorization Code/PKCE/consentimento de usuário final, pois integrações atuais são estritamente servidor-servidor por organização e nunca devem reutilizar sessões humanas (`JwtAuthGuard` rejeita tokens `integration_access` e `IntegrationAuthGuard` rejeita sessões humanas).

### 2. Criptografia Simétrica para Segredos de Assinatura HMAC vs. Hash para Credenciais de API
- `clientSecret` de APIs é armazenado apenas via hash SHA-256 (exibido uma única vez na criação/rotação).
- `signingSecret` de endpoints de webhook (saída) e `inboundSigningSecret` de aplicações (entrada) exigem recuperação em runtime para assinar/validar HMAC-SHA256; portanto são cifrados com **AES-256-GCM** usando `INTEGRATION_ENCRYPTION_KEY`, evitando armazenamento em texto puro no banco.

### 3. Assincronismo e Confiabilidade via Outbox + BullMQ Existentes
- Webhooks continuam nascendo do `OutboxEvent` transacional já consolidado (ADR 003), com novas filas `integrations`, `webhooks` e `webhooks-dlq` no mesmo cluster Redis/BullMQ e recuperação periódica no `apps/worker`.
- Não foram introduzidos brokers extras (Kafka/RabbitMQ) nem microsserviços de gateway nesta etapa.

### 4. Conectores sem Simulações Enganosas
- A fundação modela tipos futuros de conectores (`ERP_EXTERNAL`, `CRM_EXTERNAL`, `ECOMMERCE`, etc.) sem cadastrar adaptadores fictícios de terceiros; o conector funcional entregue é o `INTERNAL_LOOPBACK_ECHO`, exercitando o fluxo real API -> Outbox -> Worker -> Webhook.

### 5. Consolidação Visual do Design System e Migração Integral de Selects
- Adoção local da fonte **Inter** via `@fontsource/inter` (sem dependência de rede em runtime).
- Sistema de tema com 3 modos (`light`, `dark`, `system`) persistidos em `localStorage['core.theme']`, script síncrono anti-FOUC no `<head>` de `apps/web/index.html`, tokens CSS semânticos para superfícies, estados `:read-only` / `.input-error` / `.input-success`, tokens de preenchimento de alto contraste para botões (`.btn-primary` / `.btn-danger`) em tema escuro e eliminação de classes hardcoded incompatíveis com tema claro.
- Variantes de marca `-light.png` geradas em paleta `#0F172A` + `#3B82F6` com transparência real em `apps/web/public/assets/brand/` a partir das matrizes originais.
- Componente acessível Portal `<Select>` / `<FormSelect>` (`apps/web/src/components/Select.tsx`) com suporte a `FormData` (`name`), React Hook Form (`Controller`), busca automática a partir de 10 opções, navegação completa por teclado, scroll automático, flip vertical e posicionamento protegido contra overflow/modais (`z-[90]`). **Todas as 130 ocorrências** legadas de `<select>` (124 em páginas/modais/filtros de todos os domínios + 6 seletores de contexto do cabeçalho e gaveta mobile em `AppLayout.tsx`) foram migradas para `<Select>` / `<FormSelect>`, mantendo `0` controles `<select>` legados em `apps/web/src/`.

### 6. Endurecimento SSRF (DNS Pinning) e Rate Limiting Deslizante (Execução 13.1)
- `ssrf-guard.ts` + `webhook-dispatch.service.ts` passaram a resolver todos os registros A/AAAA, classificar IPv4 (32-bit) e IPv6 (128-bit, incluindo IPv4-mapeado, Teredo, NAT64, 6to4 e CGNAT) e conectar diretamente via `node:http` / `node:https` com `agent: false` (ignorando proxies de ambiente) e `lookup` fixado nos IPs validados mantendo `Host`/SNI originais e `rejectUnauthorized: true`, com failover sequencial limitado apenas a erros pré-resposta TCP e dentro do orçamento de `timeoutMs`.
- `integration-rate-limit.service.ts` foi atualizado de janela fixa para **janela deslizante atômica em Redis (Lua ZSET 60s)** com falha fechada (`503`) em `production` quando Redis estiver indisponível, fallback deslizante local em `development`/`test` e throttle dedicado para `POST /oauth/token`.

## Consequências

- Parceiros externos integram-se de forma rastreável e multi-tenant sob `/api/v1/integrations`, com isolamento estrito em relação ao plano administrativo humano.
- Evoluções de contratos de eventos passam a respeitar o catálogo central e políticas de versionamento.
- A interface web mantém densidade operacional de ERP com legibilidade, contraste e consistência visual entre tema claro, tema escuro e múltiplos viewports.
