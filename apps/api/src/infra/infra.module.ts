import { Global, Module, OnModuleDestroy } from '@nestjs/common';
import { createAdapters, scannerFromEnv, storageFromEnv, type ObjectStorage } from '@validate/adapters';
import { fieldCryptoFromEnv, FieldCrypto, JobProducer, redisConnection } from '@validate/core';
import { loadConfig } from '../common/config';
import { KeycloakAdminService } from './keycloak-admin.service';
import { FilesService } from './files.service';

export const STORAGE = Symbol('STORAGE');

class Producer extends JobProducer implements OnModuleDestroy {
  async onModuleDestroy() { await this.close(); }
}

@Global()
@Module({
  providers: [
    { provide: FieldCrypto, useFactory: () => fieldCryptoFromEnv() },
    { provide: STORAGE, useFactory: (): ObjectStorage => storageFromEnv() },
    { provide: JobProducer, useFactory: () => new Producer(redisConnection(loadConfig().redisUrl)) },
    KeycloakAdminService,
    FilesService,
  ],
  exports: [FieldCrypto, STORAGE, JobProducer, KeycloakAdminService, FilesService],
})
export class InfraModule {}

// Fail fast at boot if adapters are misconfigured (mocks are refused in production)
export function assertAdapters() { createAdapters(); scannerFromEnv(); }
