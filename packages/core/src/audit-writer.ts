import type { Prisma } from '@validate/database';
import { chainHash, diff, redact, type AuditPayload } from './audit-chain';

export interface AuditInput {
  orgId: string | null;
  actorType: AuditPayload['actorType'];
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  /** Why — required when Relyn staff touch customer data */
  reason?: string | null;
}

export interface AuditMeta { ipHash?: string; userAgent?: string; requestId?: string }

/**
 * The one audit writer (API and worker). Call it INSIDE the transaction of the
 * change it records, so a change can never commit without its audit event.
 */
export async function writeAudit(tx: Prisma.TransactionClient, input: AuditInput, meta: AuditMeta = {}): Promise<void> {
  const changes = diff(redact(input.before), redact(input.after));
  // Serialise writers so the hash chain never forks
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(727274)`;
  const prev = await tx.auditEvent.findFirst({ orderBy: { id: 'desc' }, select: { hash: true } });
  const payload: AuditPayload = {
    orgId: input.orgId, actorType: input.actorType, actorId: input.actorId, action: input.action,
    entityType: input.entityType, entityId: input.entityId,
    before: changes.before, after: changes.after, reason: input.reason ?? null,
    createdAt: new Date().toISOString(),
  };
  const hash = chainHash(prev?.hash ?? null, payload);
  await tx.auditEvent.create({
    data: {
      ...payload,
      before: (payload.before ?? undefined) as Prisma.InputJsonValue | undefined,
      after: (payload.after ?? undefined) as Prisma.InputJsonValue | undefined,
      createdAt: new Date(payload.createdAt),
      ip: meta.ipHash, userAgent: meta.userAgent, requestId: meta.requestId,
      prevHash: prev?.hash ?? null,
      hash,
    },
  });
}

/**
 * Bulk variant for batch operations (e.g. 5,000 cases created on submit):
 * one lock, hashes chained in memory, one INSERT. Same guarantees as writeAudit.
 */
export async function writeAuditMany(tx: Prisma.TransactionClient, inputs: AuditInput[], meta: AuditMeta = {}): Promise<void> {
  if (!inputs.length) return;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(727274)`;
  let prev = (await tx.auditEvent.findFirst({ orderBy: { id: 'desc' }, select: { hash: true } }))?.hash ?? null;
  const createdAt = new Date();
  const rows: Prisma.AuditEventCreateManyInput[] = [];
  for (const input of inputs) {
    const changes = diff(redact(input.before), redact(input.after));
    const payload: AuditPayload = {
      orgId: input.orgId, actorType: input.actorType, actorId: input.actorId, action: input.action,
      entityType: input.entityType, entityId: input.entityId,
      before: changes.before, after: changes.after, reason: input.reason ?? null,
      createdAt: createdAt.toISOString(),
    };
    const hash = chainHash(prev, payload);
    rows.push({
      ...payload,
      before: (payload.before ?? undefined) as Prisma.InputJsonValue | undefined,
      after: (payload.after ?? undefined) as Prisma.InputJsonValue | undefined,
      createdAt, ip: meta.ipHash, userAgent: meta.userAgent, requestId: meta.requestId, prevHash: prev, hash,
    });
    prev = hash;
  }
  // ids are BIGSERIAL in insertion order, so the chain order is preserved
  for (let i = 0; i < rows.length; i += 1000) await tx.auditEvent.createMany({ data: rows.slice(i, i + 1000) });
}
