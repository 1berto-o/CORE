# ADR 033 — Control Plane, Licenciamento Criptográfico, Entitlements e Provisionamento

- **Status:** Aceito (Execução 15)
- **Data:** 2026-12-02

## Contexto

Com 14 execuções de módulos empresariais consolidados, o CORE precisava evoluir da fundação administrativa multi-tenant para uma plataforma gerenciável comercial e operacionalmente tanto em modo **SaaS multi-tenant** quanto em implantações **Enterprise Dedicated**, garantindo separação entre governança de plataforma e administração de tenants.

## Decisão

1. **Control Plane dentro do monólito modular (`ControlPlaneModule`)**: manter a separação lógica rigorosa entre Control Plane (catálogo, planos, assinaturas, licenças, provisionamento) e Data Plane (módulos de negócio), evitando microsserviços prematuros.
2. **Separação estrita `PlatformAdmin` vs `ORG_ADMIN`**: adicionar `users.is_platform_admin` e isolar `PLATFORM_ONLY_PERMISSIONS` no `@core/contracts` e `bootstrap.ts`, impedindo escalada de privilégios via criação/edição de papéis de organização.
3. **Avaliação cumulativa de Entitlements (`EntitlementService` + `ModuleEntitlementGuard`)**:
   - Avaliada após `JwtAuthGuard`, `PlatformAdminGuard` e `PermissionsGuard`.
   - Cache controlado em memória por organização com invalidação imediata em alterações de catálogo, planos, assinaturas, licenças e instalações.
   - Modo de transição compatível (`ENTITLEMENT_LEGACY_FALLBACK=true`) para organizações sem assinatura explícita em upgrades, com enforcement estrito para qualquer organização que possua assinatura/licença configurada.
4. **Licenciamento Enterprise resiliente offline**:
   - Envelope assinado (`SignedLicenseEnvelope`: JSON canônico + SHA-256 + HMAC-SHA256 com `keyId` e suporte a `CONTROL_PLANE_LICENSE_PREVIOUS_SECRET` para rotação de chaves).
   - Política explícita de tolerância (`GRACE_PERIOD`, padrão `72h`) para indisponibilidade temporária do Control Plane e preservação de leitura de dados históricos, enquanto qualquer adulteração (`TAMPERED`) ou revogação (`REVOKED`) bloqueia imediatamente.
5. **Extensões futuras explícitas**: contratos `BillingProviderAdapter` e `InfrastructureProvisionerAdapter` documentam fronteiras limpas para gateway de pagamento e orquestração cloud/Kubernetes futuros sem simular integrações inexistentes.

## Consequências

- Todos os 15 módulos empresariais contratáveis ficam protegidos por `@RequireModule(...)` sem quebrar fluxos públicos, webhooks ou workers internos (`@Public()`).
- Desativar um módulo nunca exclui dados transacionais do tenant.
- O ambiente de produção em `ENTERPRISE_DEDICATED` exige `CONTROL_PLANE_LICENSE_SECRET` própria e distinta de `JWT_ACCESS_SECRET` no startup (`env.validation.ts`).
