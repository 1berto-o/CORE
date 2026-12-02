# Control Plane, Licenciamento e Provisionamento (Execução 15)

## 1. Separação Control Plane vs Data Plane

O CORE mantém a arquitetura de **monólito modular rigoroso**, separando responsabilidades em duas camadas lógicas bem definidas:

- **CORE Control Plane (`ControlPlaneModule`)**:
  - Catálogo centralizado e persistente dos **16 módulos reais** do CORE (`platform_modules`, `platform_module_dependencies`, `platform_module_history`).
  - Planos e pacotes comerciais (`platform_plans`, `platform_plan_modules`) com limites mensuráveis (`maxUsers`, `maxCompanies`, `maxBranches`, `maxIntegrationApps`).
  - Assinaturas e contratos por organização (`tenant_subscriptions`, `tenant_subscription_modules`, `tenant_subscription_history`).
  - Serviço central de avaliação de direitos (`EntitlementService`) com cache controlado e invalidação explícita.
  - Emissão, verificação criptográfica, tolerância offline e revogação de licenças (`platform_license_tokens`, `platform_license_validation_logs`).
  - Gestão de instalações e ciclo de provisionamento (`platform_installations`, `platform_installation_modules`, `platform_installation_events`).
  - Governança administrativa exclusiva para administradores da plataforma (`User.isPlatformAdmin` + `PlatformAdminGuard`).

- **CORE Data Plane (módulos empresariais)**:
  - Execução transacional de Comercial, CRM, Estoque, Compras, Financeiro, Produção, Logística, Projetos, Contratos, RH, BPM/Workflow, Contabilidade, Fiscal, Integrações e BI/Analytics.
  - Protegido cumulativamente por **RBAC (`PermissionsGuard`)** e **Entitlement (`ModuleEntitlementGuard` via `@RequireModule(...)`)**.
  - Endpoints internos de worker (`@Public()` + HMAC) e `/health/*` não sofrem bloqueio indevido de licença de módulo.

## 2. Entitlement vs RBAC (Cumulativos e Independentes)

- **Entitlement (`ModuleEntitlementGuard`)**: verifica se a **organização** possui direito vigente sobre o módulo contratado (via assinatura ativa/trial ou licença local assinada) e se o módulo não está `DISABLED` no catálogo global.
- **RBAC (`PermissionsGuard`)**: verifica se o **usuário** possui a permissão granular (`módulo.ação`) no escopo organização/empresa/filial.
- As duas camadas são independentes e cumulativas: um `ORG_ADMIN` com todas as permissões de `FISCAL` recebe `403 Forbidden` se a assinatura da organização não contemplar o módulo `FISCAL` ou estiver `SUSPENDED`.

## 3. Separação Platform Admin vs Organization Admin

- `PLATFORM_ONLY_PERMISSIONS` (`control_plane.catalog.*`, `control_plane.plans.*`, `control_plane.subscriptions.*`, `control_plane.licenses.*`, `control_plane.installations.*`, `control_plane.dashboard.read`, `control_plane.audit.read`) nunca são concedidas a papéis organizacionais (`ORG_ADMIN`, `COMPANY_ADMIN`, `VIEWER`) pelo `bootstrap.ts` nem por `RolesService`.
- O acesso às rotas globais `/api/v1/control-plane/*` exige dupla validação: `user.isPlatformAdmin === true` (`PlatformAdminGuard`) **e** a permissão granular correspondente.
- `ORG_ADMIN` possui apenas `control_plane.tenant.read` para consultar a assinatura, uso, limites e validação de licença da **própria** organização em `/api/v1/control-plane/tenant/*` e na tela `/subscription`.

## 4. SaaS Multi-tenant vs Enterprise Dedicated

| Aspecto | SaaS Multi-tenant | Enterprise Dedicated |
|---|---|---|
| Topologia | Múltiplas organizações na mesma instalação (`CORE_DEPLOYMENT_MODE=SAAS`) | Instalação dedicada por cliente (`CORE_DEPLOYMENT_MODE=ENTERPRISE_DEDICATED`) |
| Fonte primária de direitos | `TenantSubscription` + `EntitlementService` com cache controlado | `PlatformLicenseToken` assinado localmente (`SignedLicenseEnvelope` HMAC-SHA256) |
| Dependência contínua de rede | Control Plane local na mesma instância | Opera localmente sem conexão permanente com o Control Plane |
| Tolerância à expiração/offline | Transição controlada e limites por tenant | `gracePeriodHours` (padrão 72h) com estado `GRACE_PERIOD` sem bloqueio abrupto de operações essenciais; leitura preservada mesmo após expiração |
| Proteção contra adulteração | Isolamento multi-tenant + RBAC + auditoria | Canonical JSON + hash SHA-256 + HMAC-SHA256 (`timingSafeEqual`); `TAMPERED` rejeita imediatamente |

## 5. Provisionamento e Pontos de Extensão Futura

- **Ciclo de estados (`PlatformInstallation`)**: `PENDING` → `VALIDATING` → `CONFIGURING` → `PROVISIONED` (com estados operacionais `DEGRADED`, `SUSPENDED`, `DECOMMISSIONED`), validado por `ALLOWED_INSTALLATION_TRANSITIONS`, com idempotência via `idempotencyKey`.
- **Preservação de dados**: desativar um módulo na instalação ou assinatura altera apenas o direito de execução (`enabled = false`), preservando integralmente os registros operacionais no PostgreSQL.
- **Interfaces reais para extensões futuras (não simuladas)**:
  - `BillingProviderAdapter` (`billing-provider.interface.ts`): implementado por `ManualContractBillingAdapter` (`MANUAL_CONTRACT`), pronto para futura integração com gateways financeiros reais sem simulação de cobranças.
  - `InfrastructureProvisionerAdapter` (`provisioning-adapter.interface.ts`): implementado por `LocalPlatformProvisionerAdapter`, executando validação real de capacidades e dependências sem declarar criação automática de VMs, containers ou DNS externo.
