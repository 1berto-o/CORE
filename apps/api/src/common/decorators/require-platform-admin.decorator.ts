import { SetMetadata } from '@nestjs/common';

export const REQUIRE_PLATFORM_ADMIN_KEY = 'require_platform_admin';
export const RequirePlatformAdmin = () => SetMetadata(REQUIRE_PLATFORM_ADMIN_KEY, true);
