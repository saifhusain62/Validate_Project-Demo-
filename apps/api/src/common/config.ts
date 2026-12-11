import { z } from 'zod';

const b64key = z.string().refine((v) => Buffer.from(v, 'base64').length === 32, 'must be base64 of 32 bytes');
const secret = z.string().min(16);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().default(4000),
  API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  PUBLIC_WEB_URL: z.string().url().default('http://localhost:3000'),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  AUTH_ISSUER: z.string().url(),
  AUTH_AUDIENCE: z.string(),
  AUTH_JWKS_URI: z.string().url(),
  KEYCLOAK_URL: z.string().url().default('http://localhost:8080'),
  KEYCLOAK_REALM: z.string().default('validate'),
  KEYCLOAK_ADMIN_CLIENT_ID: z.string().default('validate-admin'),
  KEYCLOAK_ADMIN_CLIENT_SECRET: z.string().min(8),
  FIELD_ENCRYPTION_KEY_ID: z.string().min(1),
  FIELD_ENCRYPTION_KEYS: z.string().min(1),
  BLIND_INDEX_KEY: b64key,
  IP_HASH_SALT: secret,
  CONSENT_LINK_SECRET: secret,
  FILE_URL_SECRET: secret,
  WEBHOOK_SECRET_KYC: secret,
  WEBHOOK_SECRET_SMS: secret,
  /** Two-factor sign-in. Must stay on in production; may be turned off for local development only. */
  REQUIRE_MFA: z.enum(['true', 'false']).default('true'),
  /** keycloak = OIDC sign-in (default, production). dev = email + password form on the web app, local only. */
  AUTH_MODE: z.enum(['keycloak', 'dev']).default('keycloak'),
  DEV_AUTH_SECRET: z.string().min(16).optional(),
  DEV_LOGIN_PASSWORD: z.string().min(8).default('Validate#Dev2026'), // quote it in .env: an unquoted # starts a comment
});

export type AppConfig = ReturnType<typeof buildConfig>;
let cached: AppConfig | null = null;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (cached && env === process.env) return cached;
  const cfg = buildConfig(env);
  if (env === process.env) cached = cfg;
  return cfg;
}

function buildConfig(env: NodeJS.ProcessEnv) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    // Variable NAMES only, never values
    throw new Error(`Invalid configuration for: ${parsed.error.issues.map((i) => i.path.join('.')).join(', ')}`);
  }
  const c = parsed.data;
  if (c.NODE_ENV === 'production' && c.KEYCLOAK_ADMIN_CLIENT_SECRET === 'dev-only-change-me') {
    throw new Error('KEYCLOAK_ADMIN_CLIENT_SECRET must be changed in production');
  }
  if (c.NODE_ENV === 'production' && c.REQUIRE_MFA === 'false') {
    throw new Error('REQUIRE_MFA cannot be false in production');
  }
  if (c.AUTH_MODE === 'dev' && c.NODE_ENV === 'production') {
    throw new Error('AUTH_MODE=dev cannot be used in production');
  }
  if (c.AUTH_MODE === 'dev' && !c.DEV_AUTH_SECRET) {
    throw new Error('Invalid configuration for: DEV_AUTH_SECRET');
  }
  const cfg = {
    env: c.NODE_ENV,
    port: c.API_PORT,
    apiPublicUrl: c.API_PUBLIC_URL.replace(/\/$/, ''),
    webUrl: c.PUBLIC_WEB_URL.replace(/\/$/, ''),
    corsOrigins: c.CORS_ORIGINS.split(',').map((s) => s.trim()),
    redisUrl: c.REDIS_URL,
    auth: { issuer: c.AUTH_ISSUER, audience: c.AUTH_AUDIENCE, jwksUri: c.AUTH_JWKS_URI, requireMfa: c.REQUIRE_MFA === 'true' && c.AUTH_MODE !== 'dev', mode: c.AUTH_MODE, devSecret: c.DEV_AUTH_SECRET ?? '', devPassword: c.DEV_LOGIN_PASSWORD },
    keycloak: { url: c.KEYCLOAK_URL.replace(/\/$/, ''), realm: c.KEYCLOAK_REALM, clientId: c.KEYCLOAK_ADMIN_CLIENT_ID, clientSecret: c.KEYCLOAK_ADMIN_CLIENT_SECRET },
    ipHashSalt: c.IP_HASH_SALT,
    consentLinkSecret: c.CONSENT_LINK_SECRET,
    fileUrlSecret: c.FILE_URL_SECRET,
    webhookSecrets: { kyc: c.WEBHOOK_SECRET_KYC, sms: c.WEBHOOK_SECRET_SMS },
  };
  if (env === process.env) cached = cfg;
  return cfg;
}
