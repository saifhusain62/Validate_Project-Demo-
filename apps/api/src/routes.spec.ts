import 'reflect-metadata';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ANY_SIGNED_IN, IS_PUBLIC, PERMISSIONS_KEY } from './auth/decorators';
import { CasesController } from './cases/cases.controller';
import { OpsController } from './ops/ops.controller';
import { MeController } from './auth/me.controller';
import { HealthController } from './health/health.controller';
import { UsersController } from './users/users.controller';
import { BatchesController } from './batches/batches.controller';
import { ConsentController } from './consent/consent.controller';
import { AdminController } from './admin/admin.controller';
import { FilesController } from './files/files.controller';
import { VerifyController } from './verify/verify.controller';
import { CustomerController } from './customer/customer.controller';
import { DashboardController } from './dashboard/dashboard.controller';
import { WebhooksController } from './webhooks/webhooks.controller';

const CONTROLLERS = [CasesController, OpsController, MeController, HealthController, UsersController, BatchesController, ConsentController,
  AdminController, FilesController, VerifyController, CustomerController, DashboardController, WebhooksController];

/** Every route must declare who can call it. A new route without a declaration fails CI. */
describe('route access declarations', () => {
  for (const ctrl of CONTROLLERS) {
    const proto = ctrl.prototype as unknown as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(proto)) {
      const handler = proto[name];
      if (name === 'constructor' || typeof handler !== 'function' || Reflect.getMetadata(METHOD_METADATA, handler) === undefined) continue;
      it(`${ctrl.name}.${name} (${Reflect.getMetadata(PATH_METADATA, handler)})`, () => {
        const declared = [IS_PUBLIC, ANY_SIGNED_IN, PERMISSIONS_KEY].filter(
          (k) => Reflect.getMetadata(k, handler) !== undefined || Reflect.getMetadata(k, ctrl) !== undefined,
        );
        expect(declared).toHaveLength(1);
      });
    }
  }
});
