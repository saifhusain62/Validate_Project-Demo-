import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Permission } from '@validate/shared';
import type { Principal } from './principal';

export const IS_PUBLIC = 'isPublic';
export const PERMISSIONS_KEY = 'permissions';
export const ANY_SIGNED_IN = 'anySignedIn';

/** Opt out of authentication (health, public QR verify, consent token routes, signed webhooks). */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Require ALL listed permissions. Routes without a declaration are denied (deny-by-default). */
export const RequirePermissions = (...p: [Permission, ...Permission[]]) => SetMetadata(PERMISSIONS_KEY, p);
/** Explicitly allow any signed-in user (e.g. GET /v1/me). */
export const AnySignedIn = () => SetMetadata(ANY_SIGNED_IN, true);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): Principal => ctx.switchToHttp().getRequest().user);
