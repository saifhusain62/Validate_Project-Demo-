import { getSettings, QUEUES, transitionCase, writeAudit, TransitionError } from '@validate/core';
import { type Ctx, SYSTEM, log } from './context';

/** Runs every few minutes: SLA timers, issuer follow-ups, consent reminders (days 2 and 5), retention. */
export async function scheduledTick(ctx: Ctx) {
  const now = new Date();

  // 1. SLA ends while waiting for the issuer → system proposes unable_to_verify / issuer_no_response (still needs a second analyst)
  const expired = await ctx.db((tx) => tx.verificationCase.findMany({ where: { state: 'ISSUER_PENDING', slaDueAt: { lte: now } }, select: { id: true }, take: 500 }));
  for (const c of expired) {
    await ctx.db((tx) => transitionCase(tx, { caseId: c.id, to: 'OUTCOME_PROPOSED', actor: SYSTEM, proposal: { outcome: 'unable_to_verify', reason: 'issuer_no_response', note: 'Issuer did not respond before the SLA ended (automatic proposal).' } }))
      .catch((e) => { if (!(e instanceof TransitionError)) throw e; });
  }

  // 2. Issuer follow-ups due → overdue (shown in red to analysts)
  const overdue = await ctx.db(async (tx) => {
    const due = await tx.issuerRequest.findMany({ where: { status: 'sent', nextFollowUpAt: { lte: now } }, select: { id: true, orgId: true } });
    for (const r of due) {
      await tx.issuerRequest.update({ where: { id: r.id }, data: { status: 'overdue' } });
      await writeAudit(tx, { orgId: r.orgId, actorType: 'system', actorId: null, action: 'issuer_request.overdue', entityType: 'issuer_request', entityId: r.id, before: { status: 'sent' }, after: { status: 'overdue' } });
    }
    return due.length;
  });

  // 3. Consent reminders on day 2 and day 5
  const reminders = await ctx.db(async (tx) => {
    const links = await tx.consentLink.findMany({
      where: { purpose: 'consent', usedAt: null, expiresAt: { gt: now }, subject: { consentStatus: 'pending' },
        OR: [{ remindersSent: 0, createdAt: { lte: new Date(now.getTime() - 2 * 86_400_000) } }, { remindersSent: 1, createdAt: { lte: new Date(now.getTime() - 5 * 86_400_000) } }] },
      select: { id: true, orgId: true, remindersSent: true }, take: 2000,
    });
    for (const l of links) await tx.consentLink.update({ where: { id: l.id }, data: { remindersSent: l.remindersSent + 1 } });
    return links;
  });
  for (const l of reminders) await ctx.jobs.add(QUEUES.NOTIFICATION, { orgId: l.orgId, consentLinkId: l.id, kind: 'reminder', idempotencyKey: `notify:reminder:${l.id}:${l.remindersSent + 1}` });

  // 4. Retention: delete certificate files N months after the outcome; the run itself is logged
  const purged = await ctx.db(async (tx) => {
    const settings = await getSettings(tx);
    const cutoff = new Date(now); cutoff.setUTCMonth(cutoff.getUTCMonth() - settings.documentRetentionMonths);
    return tx.document.findMany({ where: { scanStatus: { in: ['clean', 'infected'] }, certificate: { case: { decidedAt: { lte: cutoff } } } }, select: { id: true, orgId: true, storageKey: true, mime: true }, take: 500 });
  });
  for (const d of purged) {
    await ctx.storage.delete(d.storageKey).catch(() => undefined);
    if (d.mime.startsWith('image/')) await ctx.storage.delete(d.storageKey.replace(/original\.\w+$/, 'delivered.jpg')).catch(() => undefined);
    await ctx.db(async (tx) => {
      await tx.document.update({ where: { id: d.id }, data: { scanStatus: 'purged' } });
      await writeAudit(tx, { orgId: d.orgId, actorType: 'system', actorId: null, action: 'retention.document_purged', entityType: 'document', entityId: d.id });
    });
  }
  log({ job: 'scheduled', slaProposals: expired.length, overdueRequests: overdue, reminders: reminders.length, purged: purged.length });
}
