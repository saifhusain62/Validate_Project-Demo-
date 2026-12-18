import { KycModule } from './kyc/kyc.module';
import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { AuditModule } from './audit/audit.module';
import { AuditRequiredInterceptor } from './audit/audit-required.interceptor';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { PermissionsGuard } from './auth/permissions.guard';
import { HealthController } from './health/health.controller';
import { CasesModule } from './cases/cases.module';
import { OpsModule } from './ops/ops.module';
import { InfraModule } from './infra/infra.module';
import { UsersModule } from './users/users.module';
import { BatchesModule } from './batches/batches.module';
import { ConsentModule } from './consent/consent.module';
import { AdminModule } from './admin/admin.module';
import { FilesController } from './files/files.controller';
import { VerifyController } from './verify/verify.controller';
import { CustomerController } from './customer/customer.controller';
import { DashboardController } from './dashboard/dashboard.controller';
import { WebhooksController } from './webhooks/webhooks.controller';
import { ipTracker, userOrTokenTracker } from './common/user-throttler.guard';

@Module({
  imports: [
    ThrottlerModule.forRoot([
      { name: 'user', ttl: 60_000, limit: 60, getTracker: userOrTokenTracker },
      { name: 'ip', ttl: 60_000, limit: 300, getTracker: ipTracker },
    ]),
    PrismaModule, InfraModule, AuditModule, AuthModule, CasesModule, OpsModule, UsersModule, BatchesModule, ConsentModule, AdminModule, KycModule,
  ],
  controllers: [HealthController, FilesController, VerifyController, CustomerController, DashboardController, WebhooksController],
  providers: [
    // Order: rate-limit → authenticate (2FA, active user) → authorize (deny by default)
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditRequiredInterceptor },
  ],
})
export class AppModule {}
