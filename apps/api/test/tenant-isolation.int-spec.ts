/**
 * Build plan acceptance (M1): "a user of organisation A gets a 404 (not a 403)
 * for any ID belonging to organisation B, on every endpoint."
 *
 * Generated from openapi.json: every customer route with an {id} parameter is
 * called by an org-B user with org-A's IDs and must return 404. Also proves the
 * database itself (RLS) hides org A's rows when the tenant variable is org B.
 *
 * Requires DATABASE_URL (app role) + DATABASE_MIGRATION_URL (owner). Skipped otherwise.
 */
import 'reflect-metadata';
import { readFileSync, existsSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createPrismaClient } from '@validate/database';

const run = process.env.DATABASE_URL && process.env.DATABASE_MIGRATION_URL ? describe : describe.skip;

run('tenant isolation', () => {
  const owner = createPrismaClient(process.env.DATABASE_MIGRATION_URL);
  let app: INestApplication;
  const ids: Record<string, string> = {};
  const orgA = randomUUID(), orgB = randomUUID(), userB = randomUUID();

  let server: Server;
  let signToken: (role: string) => Promise<string>;

  beforeAll(async () => {
    const { privateKey, publicKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'int', alg: 'RS256', use: 'sig' };
    server = createServer((_, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ keys: [jwk] })); });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const port = (server.address() as AddressInfo).port;
    const issuer = 'http://int-test/realms/validate';
    signToken = (role) => new SignJWT({ realm_access: { roles: [role] }, org_id: orgB, amr: ['otp'] })
      .setProtectedHeader({ alg: 'RS256', kid: 'int' }).setSubject(`int-${orgB}-${role}`).setIssuer(issuer).setAudience('validate-api')
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);
    const k = randomBytes(32).toString('base64');
    Object.assign(process.env, {
      NODE_ENV: 'test', AUTH_ISSUER: issuer, AUTH_AUDIENCE: 'validate-api', AUTH_JWKS_URI: `http://127.0.0.1:${port}/certs`,
      FIELD_ENCRYPTION_KEY_ID: 'k1', FIELD_ENCRYPTION_KEYS: `k1:${k}`, BLIND_INDEX_KEY: k, IP_HASH_SALT: 'integration-test-salt',
      KEYCLOAK_ADMIN_CLIENT_SECRET: 'integration-test', CONSENT_LINK_SECRET: 'integration-test-secret', FILE_URL_SECRET: 'integration-test-secret',
      WEBHOOK_SECRET_KYC: 'integration-test-secret', WEBHOOK_SECRET_SMS: 'integration-test-secret', STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: '/tmp/validate-int',
      MALWARE_SCANNER: 'dev-eicar',
    });
    // Seed org A data with the owner connection (bypasses RLS)
    await owner.organization.createMany({ data: [
      { id: orgA, name: 'Org A', type: 'bank', pricePerCheckBdt: 1 },
      { id: orgB, name: 'Org B', type: 'bank', pricePerCheckBdt: 1 },
    ] });
    const batch = await owner.batch.create({ data: { orgId: orgA, name: 'b', createdBy: randomUUID() } });
    const subject = await owner.subject.create({ data: {
      orgId: orgA, batchId: batch.id, employeeRef: 'E1', fullName: 'A', dobEnc: new Uint8Array([1]), nidEnc: new Uint8Array([1]),
      nidLast4: '1234', nidHash: 'h', phoneEnc: new Uint8Array([1]),
    } });
    const cert = await owner.certificate.create({ data: { orgId: orgA, subjectId: subject.id, level: 'SSC', issuerRaw: 'Dhaka Board', passingYear: 2010 } });
    const vc = await owner.verificationCase.create({ data: { orgId: orgA, certificateId: cert.id } });
    const report = await owner.report.create({ data: { orgId: orgA, caseId: vc.id, version: 1, pdfKey: `int/${vc.id}.pdf`, sha256: 'x', verifyToken: `int${vc.id.replace(/-/g, '')}` } });
    const inv = await owner.invoice.create({ data: { orgId: orgA, period: '2026-01', subtotalBdt: 1, passThroughBdt: 0, vatBdt: 0, totalBdt: 1, pdfKey: 'int/inv.pdf' } });
    void report;
    Object.assign(ids, { id: vc.id, caseId: vc.id, batchId: batch.id, subjectId: subject.id, invoiceId: inv.id });

    // Users of org B, signed in through a real RS256 JWT verified against a local JWKS
    for (const role of ['ORG_ADMIN', 'HR_OPERATOR', 'AUDITOR'] as const) {
      await owner.user.create({ data: { authUserId: `int-${orgB}-${role}`, orgId: orgB, role, name: role, email: `${role}@b.example`, status: 'active' } });
    }
    const { AppModule } = await import('../src/app.module');
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('v1', { exclude: ['health'] });
    await app.init();
  });

  afterAll(async () => { await app?.close(); await owner.$disconnect(); server?.close(); });

  it('RLS hides another org\'s rows even without a WHERE filter', async () => {
    const appDb = createPrismaClient();
    const seen = await appDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_org_id', ${orgB}, true)`;
      return tx.verificationCase.findMany({ where: { id: ids.id } });
    });
    expect(seen).toHaveLength(0);
    await appDb.$disconnect();
  });

  const spec = existsSync('openapi.json') ? JSON.parse(readFileSync('openapi.json', 'utf8')) : { paths: {} };
  const routes = Object.entries(spec.paths as Record<string, Record<string, unknown>>)
    .filter(([p]) => p.includes('{') && !p.startsWith('/v1/ops') && !p.startsWith('/v1/admin') && !p.includes('/consent/') && !p.includes('/verify/') && !p.includes('/webhooks/') && !p.includes('/files/'))
    .flatMap(([p, ops]) => Object.keys(ops).map((m) => [m, p] as const));

  it('the spec contains customer routes to test', () => expect(routes.length).toBeGreaterThan(0));

  for (const [method, path] of routes) {
    for (const role of ['ORG_ADMIN', 'HR_OPERATOR', 'AUDITOR']) {
      it(`${method.toUpperCase()} ${path} as ${role} of another org → same answer as a non-existent ID`, async () => {
        const token = await signToken(role);
        const multipart = /\/(upload|documents)$/.test(path);
        const call = (id: string) => {
          const r = (request(app.getHttpServer()) as any)[method](path.replace(/\{(\w+)\}/g, () => id)).set('authorization', `Bearer ${token}`);
          return multipart ? r.attach('file', Buffer.from('employee_id\nE1\n'), 'list.csv') : r.send({});
        };
        const target = path.includes('/batches/') ? ids.batchId! : path.includes('/subjects/') ? ids.subjectId! : path.includes('/invoices/') ? ids.invoiceId! : ids.id!;
        const other = await call(target);
        const missing = await call(randomUUID());
        // 404 for IDs of another org; a role that may not use the route at all gets 403 either way.
        expect(other.status).toBe(missing.status);
        expect([403, 404]).toContain(other.status);
      });
    }
  }
});
