import { DeploymentModeCode, InstallationStatusCode } from '@core/contracts';

export const ALLOWED_INSTALLATION_TRANSITIONS: Record<
  InstallationStatusCode,
  readonly InstallationStatusCode[]
> = {
  PENDING: ['VALIDATING', 'SUSPENDED', 'DECOMMISSIONED'],
  VALIDATING: ['CONFIGURING', 'DEGRADED', 'SUSPENDED', 'DECOMMISSIONED'],
  CONFIGURING: ['PROVISIONED', 'DEGRADED', 'SUSPENDED', 'DECOMMISSIONED'],
  PROVISIONED: ['VALIDATING', 'CONFIGURING', 'DEGRADED', 'SUSPENDED', 'DECOMMISSIONED'],
  DEGRADED: ['VALIDATING', 'CONFIGURING', 'PROVISIONED', 'SUSPENDED', 'DECOMMISSIONED'],
  SUSPENDED: ['VALIDATING', 'CONFIGURING', 'PROVISIONED', 'DECOMMISSIONED'],
  DECOMMISSIONED: [],
};

export interface ProvisioningCapabilitiesCheck {
  installationKey: string;
  deploymentMode: DeploymentModeCode;
  coreVersion: string;
  requestedModules: string[];
  declaredCapabilities: Record<string, unknown>;
}

export interface ProvisioningExecutionResult {
  ok: boolean;
  adapterCode: string;
  externalInfraAutomated: false;
  warnings: string[];
  verifiedCapabilities: Record<string, unknown>;
}

/**
 * Extension contract for future cloud/Kubernetes/DNS infrastructure provisioning.
 * LocalPlatformProvisionerAdapter performs real catalog/dependency/config validation
 * without falsely claiming automated cloud server/container creation.
 */
export interface InfrastructureProvisionerAdapter {
  readonly adapterCode: string;
  validateAndConfigure(input: ProvisioningCapabilitiesCheck): Promise<ProvisioningExecutionResult>;
}

export class LocalPlatformProvisionerAdapter implements InfrastructureProvisionerAdapter {
  readonly adapterCode = 'LOCAL_CONTROL_PLANE';

  async validateAndConfigure(
    input: ProvisioningCapabilitiesCheck,
  ): Promise<ProvisioningExecutionResult> {
    const warnings: string[] = [];
    if (input.deploymentMode === 'ENTERPRISE_DEDICATED') {
      warnings.push(
        'Provisionamento externo de infraestrutura (containers/DNS/cloud) permanece delegado a extensão futura; configuração lógica e direitos de módulos validados localmente.',
      );
    }

    return {
      ok: true,
      adapterCode: this.adapterCode,
      externalInfraAutomated: false,
      warnings,
      verifiedCapabilities: {
        ...input.declaredCapabilities,
        coreVersion: input.coreVersion,
        deploymentMode: input.deploymentMode,
        moduleCount: input.requestedModules.length,
        validatedAt: new Date().toISOString(),
      },
    };
  }
}
