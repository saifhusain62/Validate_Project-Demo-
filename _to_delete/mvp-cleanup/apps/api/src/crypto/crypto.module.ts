import { Global, Module } from '@nestjs/common';
import { FieldCrypto } from './field-crypto';
import { loadConfig } from '../common/config';

@Global()
@Module({
  providers: [{
    provide: FieldCrypto,
    useFactory: () => {
      const c = loadConfig().crypto;
      return new FieldCrypto(c.activeKeyId, c.keys, Buffer.from(c.blindIndexKey, 'base64'));
    },
  }],
  exports: [FieldCrypto],
})
export class CryptoModule {}
