import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasPermission, type Permission } from '@validate/shared';
import { ANY_SIGNED_IN, IS_PUBLIC, PERMISSIONS_KEY } from './decorators';
import type { Principal } from './principal';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const user: Principal | undefined = ctx.switchToHttp().getRequest().user;
    if (!user) throw new ForbiddenException();
    if (this.reflector.getAllAndOverride<boolean>(ANY_SIGNED_IN, targets)) return true;
    const required = this.reflector.getAllAndOverride<Permission[]>(PERMISSIONS_KEY, targets);
    if (!required?.length || !required.every((p) => hasPermission(user.role, p))) throw new ForbiddenException();
    return true;
  }
}
