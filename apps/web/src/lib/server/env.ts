import 'server-only';

const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`${k} is required`); return v; };

export const env = {
  get apiUrl() { return (process.env.API_INTERNAL_URL ?? 'http://localhost:4000').replace(/\/$/, ''); },
  get webUrl() { return (process.env.PUBLIC_WEB_URL ?? 'http://localhost:3000').replace(/\/$/, ''); },
  get issuer() { return need('AUTH_ISSUER').replace(/\/$/, ''); },
  get clientId() { return process.env.AUTH_WEB_CLIENT_ID ?? 'validate-web'; },
  get redisUrl() { return process.env.REDIS_URL ?? 'redis://localhost:6379'; },
  /** dev = email + password form on this site (local only); keycloak = OIDC redirect. */
  get devLogin() { return process.env.AUTH_MODE === 'dev'; }, // the API refuses AUTH_MODE=dev in production
  get secure() { return process.env.NODE_ENV === 'production'; },
};
