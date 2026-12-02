import { SetMetadata } from '@nestjs/common';
import { CoreModuleCode } from '@core/contracts';

export const REQUIRE_MODULE_KEY = 'require_module';
export const RequireModule = (moduleCode: CoreModuleCode) =>
  SetMetadata(REQUIRE_MODULE_KEY, moduleCode);
