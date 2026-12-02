export interface ControlPlaneOverview {
  runtime: {
    deploymentMode: 'SAAS' | 'ENTERPRISE_DEDICATED';
    installationKey: string;
    coreVersion: string;
    activeSigningKeyId: string;
    keyRotationReady: boolean;
    gracePeriodHoursDefault: number;
  };
  totals: {
    organizations: number;
    modulesTotal: number;
    modulesActive: number;
    modulesDisabled: number;
    plansTotal: number;
    plansActive: number;
    subscriptionsByStatus: Record<string, number>;
    licensesByStatus: Record<string, number>;
    installationsTotal: number;
    installationsProvisioned: number;
    installationsDegradedOrOffline: number;
  };
  installations: Array<{
    id: string;
    installationKey: string;
    name: string;
    deploymentMode: 'SAAS' | 'ENTERPRISE_DEDICATED';
    status: string;
    healthStatus: string;
    lastSyncAt: string | null;
    lastHeartbeatAt: string | null;
  }>;
  recentValidations: Array<{
    id: string;
    outcome: string;
    offlineMode: boolean;
    validatedAt: string;
    organization?: { id: string; name: string; slug: string } | null;
    detailsJson?: Record<string, unknown>;
  }>;
  recentInstallationEvents: Array<{
    id: string;
    eventType: string;
    fromStatus: string | null;
    toStatus: string | null;
    message: string;
    createdAt: string;
    installation?: { id: string; installationKey: string; name: string };
  }>;
  recentAudits: Array<{
    id: string;
    action: string;
    resourceType: string;
    resourceId: string;
    createdAt: string;
  }>;
}

export interface PlatformModuleItem {
  id: string;
  code: string;
  name: string;
  description: string;
  category: string;
  status: 'ACTIVE' | 'DEPRECATED' | 'DISABLED';
  isCore: boolean;
  minCoreVersion: string;
  defaultEnabled: boolean;
  sortOrder: number;
  features: string[];
  dependencies: Array<{ id: string; code: string; name: string; isRequired: boolean }>;
  dependents: Array<{ id: string; code: string; name: string; isRequired: boolean }>;
  history?: Array<{
    id: string;
    action: string;
    reason: string | null;
    createdAt: string;
    changedBy?: { id: string; email: string; name: string } | null;
  }>;
}

export interface PlatformPlanItem {
  id: string;
  code: string;
  name: string;
  description: string;
  status: 'ACTIVE' | 'ARCHIVED';
  deploymentMode: 'SAAS' | 'ENTERPRISE_DEDICATED';
  trialDays: number;
  limitsJson: Record<string, number | null>;
  moduleCodes: string[];
  _count?: { subscriptions: number };
}

export interface SubscriptionItem {
  id: string;
  organizationId: string;
  status: 'DRAFT' | 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'EXPIRED' | 'CANCELLED';
  deploymentMode: 'SAAS' | 'ENTERPRISE_DEDICATED';
  startsAt: string;
  endsAt: string | null;
  trialEndsAt: string | null;
  autoRenew: boolean;
  billingAdapter: string;
  billingExternalRef: string | null;
  limitsOverrideJson: Record<string, number | null>;
  notes: string | null;
  organization: { id: string; name: string; slug: string; status: string };
  plan: { id: string; code: string; name: string; limitsJson: Record<string, number | null> };
  modules: Array<{ module: { code: string; name: string }; enabled: boolean }>;
  _count?: { licenseTokens: number };
}

export interface LicenseItem {
  id: string;
  licenseNumber: string;
  organizationId: string;
  deploymentMode: 'SAAS' | 'ENTERPRISE_DEDICATED';
  status: 'ACTIVE' | 'GRACE_PERIOD' | 'EXPIRED' | 'REVOKED';
  keyId: string;
  issuedAt: string;
  expiresAt: string;
  gracePeriodHours: number;
  payloadJson: Record<string, unknown>;
  payloadHash: string;
  signature: string;
  lastValidatedAt: string | null;
  lastOutcome: string | null;
  organization: { id: string; name: string; slug: string };
  installation?: { id: string; installationKey: string; name: string } | null;
}

export interface InstallationItem {
  id: string;
  installationKey: string;
  name: string;
  deploymentMode: 'SAAS' | 'ENTERPRISE_DEDICATED';
  organizationId: string | null;
  coreVersion: string;
  status: string;
  healthStatus: string;
  environmentLabel: string;
  gracePeriodHours: number;
  lastHeartbeatAt: string | null;
  lastSyncAt: string | null;
  capabilitiesJson?: Record<string, unknown>;
  organization?: { id: string; name: string; slug: string } | null;
  modules: Array<{
    id: string;
    installed: boolean;
    enabled: boolean;
    configuredVersion: string;
    module: { code: string; name: string; isCore?: boolean };
  }>;
  events?: Array<{
    id: string;
    eventType: string;
    fromStatus: string | null;
    toStatus: string | null;
    message: string;
    createdAt: string;
    actor?: { email: string; name: string } | null;
  }>;
  licenseTokens?: LicenseItem[];
}

export function formatDateTimeBr(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR');
}

export function formatStatusBadge(status: string): { label: string; cls: string } {
  const s = status.toUpperCase();
  if (['ACTIVE', 'PROVISIONED', 'HEALTHY', 'VALID'].includes(s)) {
    return { label: s, cls: 'badge-active' };
  }
  if (['TRIAL', 'VALIDATING', 'CONFIGURING', 'PENDING', 'GRACE_PERIOD', 'DEPRECATED', 'DEGRADED'].includes(s)) {
    return { label: s, cls: 'badge-warn' };
  }
  if (['SUSPENDED', 'EXPIRED', 'REVOKED', 'TAMPERED', 'DISABLED', 'OFFLINE', 'DECOMMISSIONED'].includes(s)) {
    return { label: s, cls: 'badge-inactive' };
  }
  return { label: s, cls: 'badge-neutral' };
}
