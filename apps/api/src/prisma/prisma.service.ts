import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient, prismaAdapter, withRelynContext, withTenant, type Prisma } from '@validate/database';
import type { Scope } from '../auth/tenant';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() { super({ adapter: prismaAdapter() }); }
  async onModuleInit() { if (process.env.SKIP_DB_CONNECT !== '1') await this.$connect(); }
  async onModuleDestroy() { await this.$disconnect(); }

  /** Tenant-scoped transaction (RLS session variable set). */
  tenant<T>(orgId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>) { return withTenant(this, orgId, fn); }
  /** Cross-tenant transaction for Relyn staff and jobs — callers audit with a reason. */
  relyn<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>) { return withRelynContext(this, fn); }
  /** Pick by request scope. */
  scoped<T>(scope: Scope, fn: (tx: Prisma.TransactionClient) => Promise<T>) {
    return scope.kind === 'tenant' ? this.tenant(scope.orgId, fn) : this.relyn(fn);
  }
}
