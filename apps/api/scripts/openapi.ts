// Writes openapi.json without a database or identity provider.
// Used by CI and by the generated tenant-isolation test suite.
import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { NestFactory } from '@nestjs/core';

process.env.SKIP_DB_CONNECT = '1';
const k = randomBytes(32).toString('base64');
Object.assign(process.env, {
  AUTH_ISSUER: process.env.AUTH_ISSUER ?? 'http://localhost/realm',
  AUTH_AUDIENCE: process.env.AUTH_AUDIENCE ?? 'validate-api',
  AUTH_JWKS_URI: process.env.AUTH_JWKS_URI ?? 'http://localhost/certs',
  FIELD_ENCRYPTION_KEY_ID: 'k1', FIELD_ENCRYPTION_KEYS: `k1:${k}`, BLIND_INDEX_KEY: k, IP_HASH_SALT: 'openapi-generation-only',
  KEYCLOAK_ADMIN_CLIENT_SECRET: 'openapi-only', CONSENT_LINK_SECRET: 'openapi-generation-only', FILE_URL_SECRET: 'openapi-generation-only',
  WEBHOOK_SECRET_KYC: 'openapi-generation-only', WEBHOOK_SECRET_SMS: 'openapi-generation-only', STORAGE_DRIVER: 'local', MALWARE_SCANNER: 'dev-eicar',
  DATABASE_URL: process.env.DATABASE_URL ?? 'postgresql://openapi@localhost/none', NODE_ENV: 'development',
});

(async () => {
  const { AppModule } = await import('../src/app.module');
  const { buildOpenApi } = await import('../src/openapi');
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('v1', { exclude: ['health'] });
  await app.init();
  writeFileSync('openapi.json', JSON.stringify(buildOpenApi(app), null, 2));
  await app.close();
  console.log(`openapi.json written (${Object.keys(JSON.parse(JSON.stringify(buildOpenApi(app).paths))).length} paths)`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
