import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Load the monorepo root .env (Node ≥ 21.7) so every app shares one config file.
// fileURLToPath (not URL.pathname): folder names with spaces must stay spaces, not %20.
const rootEnv = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
else if (process.env.NODE_ENV !== 'production') console.warn(`[validate] ${rootEnv} not found — run \`pnpm setup\` in the project root`);

const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
];

/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@validate/shared'],
  serverExternalPackages: ['ioredis'],
  experimental: { serverActions: { bodySizeLimit: '12mb' } },
  async headers() { return [{ source: '/:path*', headers: securityHeaders }]; },
};
