import { SetMetadata } from '@nestjs/common';
import { IntegrationScopeCode } from '@core/contracts';

export const INTEGRATION_SCOPES_KEY = 'integration_scopes';

export const RequireIntegrationScopes = (...scopes: IntegrationScopeCode[]) =>
  SetMetadata(INTEGRATION_SCOPES_KEY, scopes);
