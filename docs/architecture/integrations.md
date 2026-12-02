# Arquitetura da Plataforma de Integrações e Ecossistema (`IntegrationsModule`)

## 1. Papel no Monólito Modular

A Execução 13 introduz o domínio de integrações (`apps/api/src/modules/integrations/`) mantendo rigorosamente o padrão de monólito modular do CORE (NestJS + PostgreSQL + Prisma + Redis + BullMQ + Outbox transacional), preparando fronteiras explícitas de domínio sem criar microsserviços prematuros.

### Princípios de Fronteira e Isolamento
- **Propriedade exclusiva de dados:** tabelas `integration_*` pertencem apenas a `IntegrationsModule`. Módulos de negócio nunca escrevem nessas tabelas durante suas transações.
- **Publicação desacoplada via Outbox:** alterações nos domínios (`commercial`, `inventory`, `purchasing`, `finance`, `logistics`, `production`, `crm`, `projects`, `contracts`, `hr`, `workflow`, `accounting`, `fiscal`, `integrations`) gravam `OutboxEvent` na mesma transação ACID; o worker BullMQ (`apps/worker/src/integrations-worker.ts`) consome o Outbox em lote e aciona o fanout assíncrono para webhooks.
- **Anti-loop de eventos:** eventos originados pelo próprio subsistema de entregas/recebimento externo (`NON_WEBHOOK_TRIGGER_EVENTS`) nunca disparam novos webhooks recursivos.
- **Multi-tenancy obrigatório:** toda aplicação, credencial, endpoint de webhook, entrega, evento recebido, conector e log pertence a um `organizationId` resolvido a partir da sessão administrativa autenticada ou das credenciais da aplicação integrada. Tentativas de sobrescrever `x-organization-id` ou `?organizationId=` divergentes resultam em HTTP `403`.

## 2. Autenticação e Autorização da API Pública (`/api/v1/integrations`)

### Separação Estrita de Identidades
- **Sessão humana (`JwtAuthGuard`):** exige tokens sem `typ: 'integration_access'` e recusa tokens M2M de integração.
- **Autenticação de integração (`IntegrationAuthGuard`):** recusa tokens de sessão humana e aceita:
  1. **OAuth 2.0 Client Credentials (`POST /api/v1/integrations/oauth/token`):** emite JWT assinado com segredo exclusivo `INTEGRATION_TOKEN_SECRET` (`typ: 'integration_access'`, `aud: 'core-integrations-api'`, TTL padrão configurável de 900s via `INTEGRATION_TOKEN_TTL_SECONDS`).
  2. **API Key / Credencial por aplicação:** cabeçalhos `X-Core-Client-Id` + `X-Core-Client-Secret` ou `Authorization: ApiKey <clientId>.<clientSecret>`.
- **Armazenamento seguro:** `clientSecret` é gerado com prefixo `core_sec_`, exibido **apenas uma única vez** na criação ou rotação, e persistido apenas como hash SHA-256 comparado com `crypto.timingSafeEqual`.
- **Escopos, RBAC e Rate Limiting:** endpoints administrativos (`/api/v1/integrations/apps`, `/webhooks`, `/deliveries`, `/catalog`, `/logs`, `/connectors`) exigem RBAC granular (`integrations.dashboard.read`, `integrations.apps.*`, `integrations.webhooks.*`, `integrations.catalog.read`, `integrations.logs.read`, `integrations.connectors.*`). Endpoints públicos (`/api/v1/integrations/public/v1/*`) exigem `@RequireIntegrationScopes(...)` por escopo explícito (negando acesso por padrão) e aplicam **Sliding Window atômico em Redis** (`ZREMRANGEBYSCORE` + `ZCARD` + `ZADD` + `PEXPIRE` em Lua sobre 60s, `integration-rate-limit.service.ts`), além de throttle dedicado em `POST /oauth/token` (`60 req/min` por `client_id`), retornando `429` + `Retry-After` e cabeçalhos `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` e `X-RateLimit-Policy: <limit>;w=60;policy=sliding-window`. Em `production`, Redis é obrigatório (falha fechada `503` se indisponível, nunca liberando tráfego sem limite); em `development`/`test`, há fallback em memória por instância.

## 3. Webhooks, Segurança SSRF, DNS Pinning e DLQ

- **Criptografia de segredos em repouso:** `signingSecret` (`whsec_*`) de endpoints de saída e `inboundSigningSecret` de aplicações são criptografados com **AES-256-GCM** (`v1:<iv>:<tag>:<ciphertext>`) usando chave derivada de `INTEGRATION_ENCRYPTION_KEY`.
- **Assinatura de saída (`webhook-dispatch.service.ts`):**
  - `X-Core-Signature: v1=<hmac_sha256("${timestamp}.${payload}")>`
  - `X-Core-Timestamp` (epoch seconds), `X-Core-Event`, `X-Core-Event-Id`, `X-Core-Delivery-Id`, `X-Correlation-Id`.
- **Proteção SSRF e anti-DNS Rebinding (`ssrf-guard.ts` + `webhook-dispatch.service.ts`):**
  - **Validação estrita de URL e hostname:** rejeita credenciais embutidas (`user:pass@`), protocolos não HTTP(S) (apenas `https://` quando `requireHttps=true` em `production`), `localhost`, `.local`, `.internal`, `*.arpa` e hosts de metadados.
  - **Classificação IPv4 (32-bit) + IPv6 (128-bit):** rejeita endereços privados, loopback (`127.0.0.0/8`, `::1`), CGNAT (`100.64.0.0/10`), link-local (`169.254.0.0/16`, `fe80::/10`, `%zone`), multicast, reservados, ULA (`fc00::/7`), Teredo (`2001::/32`), NAT64 (`64:ff9b::/96`, `64:ff9b:1::/48`), 6to4 (`2002::/16`) e IPv4 mapeado em IPv6 (`::ffff:127.0.0.1`, `::ffff:7f00:1`).
  - **Resolução exaustiva de registros A e AAAA:** `dns.lookup(hostname, { all: true, verbatim: true })` rejeita o destino se **qualquer** registro retornado (mesmo em respostas mistas público+privado) for privado/reservado e falha fechado (`DNS_RESOLUTION_FAILED`) quando `allowPrivateWebhooks=false`.
  - **Conexão HTTP com IP fixado e failover sequencial seguro (`dispatchPinnedWebhookRequest`):** instancia requisição direta via `node:http` / `node:https` com `agent: false` (ignorando `HTTP_PROXY`/`HTTPS_PROXY`), `autoSelectFamily: false` e função `lookup` customizada fixada exclusivamente no IP candidato validado, eliminando janela TOCTOU de DNS rebinding e preservando `Host` e SNI TLS (`servername` = hostname original, `rejectUnauthorized: true`). Quando o DNS retorna múltiplos IPs públicos validados (até 4 candidatos, priorizando IPv4), executa **failover sequencial limitado exclusivamente a falhas de transporte pré-resposta** (`ECONNREFUSED`, `ENETUNREACH`, `EHOSTUNREACH`, `ECONNRESET`, `ETIMEDOUT`, timeout dentro do orçamento total), jamais fazendo failover em erros de certificado TLS (`TLS_ERROR`) ou respostas HTTP recebidas (`2xx`/`3xx`/`4xx`/`5xx`).
  - **Revalidação por tentativa:** `WebhookDispatchService` executa `resolveAndValidateWebhookTarget` + `dispatchPinnedWebhookRequest` a cada tentativa/retentativa do BullMQ, impedindo DNS rebinding entre retries.
  - **Redirecionamentos:** respostas HTTP `3xx` são bloqueadas por padrão (`REDIRECT_BLOCKED`). Caso um fluxo controlado utilize `validateWebhookRedirectHop`, há limite de saltos, bloqueio de downgrade HTTPS->HTTP em produção (`REDIRECT_DOWNGRADE_BLOCKED`) e revalidação completa de URL, DNS e IP.
- **Confiabilidade, DLQ e Idempotência:**
  - Chave única `(endpointId, eventId)` em `IntegrationWebhookDelivery` impede duplicação no fanout.
  - Claim atômico de entrega antes do envio HTTP evita concorrência entre retries e recuperações periódicas.
  - Falhas transitórias (5xx, timeout, rede) reagendam com backoff exponencial (`RETRY_SCHEDULED` -> fila BullMQ `webhooks` com `delay`); ao atingir `maxAttempts`, a entrega vai para `DEAD_LETTER` e o endpoint é automaticamente marcado como `SUSPENDED` quando atinge `failureThreshold` falhas consecutivas.
  - Operadores autorizados (`integrations.webhooks.manage`) podem reprocessar entregas individuais ou em lote (DLQ) com auditoria completa.
- **Recebimento Inbound (`POST /api/v1/integrations/public/v1/inbound/events`):**
  - Exige assinatura HMAC-SHA256 com segredo da aplicação, valida janela anti-replay (`±300s`) e aplica chave única `(organizationId, sourceSystem, externalEventId)` para idempotência.

## 4. Catálogo de Eventos e Conectores

- **Catálogo central (`event-catalog.ts`):** cataloga 27 eventos versionados (`v1`) de todos os domínios do CORE (incluindo eventos fiscais e contábeis), documentando payload de referência, chaves sensíveis redatadas (`redactSensitiveKeys`) e verificação de compatibilidade para evolução de contratos.
- **Conectores (`IntegrationConnector`):** define estrutura extensível para futuros conectores (`ERP_EXTERNAL`, `CRM_EXTERNAL`, `ECOMMERCE`, `PAYMENT_GATEWAY`, `LOGISTICS_CARRIER`, `FISCAL_GATEWAY`, `HR_EXTERNAL`, `BI_ANALYTICS`) e fornece o tipo demonstrável real **`INTERNAL_LOOPBACK_ECHO`**, que valida payloads e emite eventos reais via Outbox/Worker sem simular provedores externos inexistentes.

## 5. Observabilidade, Garantias Reais e Limitações Conhecidas

- Todas as chamadas à API pública e tentativas de webhook são registradas sem segredos/tokens completos em `IntegrationApiRequestLog` e `IntegrationWebhookAttempt`, correlacionáveis por `correlationId`.
- **Garantias reais do transporte HTTP de webhooks:**
  - Conexão TCP/TLS é aberta diretamente contra o IP previamente validado pelo `ssrf-guard.ts` (sem nova consulta DNS no socket e sem uso de `HTTP_PROXY`/`HTTPS_PROXY`), preservando `Host` e validação estrita de certificado TLS (`rejectUnauthorized: true`, SNI intacto).
  - Em `production`, URLs `http://` são rejeitadas e credenciais na URL são proibidas em qualquer ambiente.
- **Limitações remanescentes:**
  1. Quando `INTEGRATION_ALLOW_PRIVATE_WEBHOOKS=true` (usado apenas em desenvolvimento/homologação controlada), destinos locais/privados são intencionalmente autorizados.
  2. O failover sequencial multi-IP limita-se a até 4 endereços públicos já validados dentro do orçamento total de `timeoutMs`; caso todos falhem ou o tempo restante seja insuficiente (`< 250ms`), o retry (com nova resolução DNS) é delegada à fila BullMQ.
  3. A entrega garante tentativa assinada, retry/backoff e DLQ no CORE; idempotência e processamento semântico final cabem ao receptor.
- **Rate limiting e falha fechada em produção:** implementado com janela deslizante atômica em Redis (Lua Sorted Set de `60_000ms`), eliminando rajadas na virada de minuto (`2x` burst). Em `production`, se o Redis estiver indisponível ou não configurado, o controlador recusa chamadas de integração com HTTP `503` (falha fechada, sem liberar acesso ilimitado). Em `development`/`test`, degrada para janela deslizante local em memória (`backend: 'memory_fallback'`). Operações internas de worker e saúde não passam por esse limitador.
