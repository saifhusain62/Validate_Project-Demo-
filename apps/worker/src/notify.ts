import { aad, consentToken, writeAudit } from '@validate/core';
import { type Ctx, log } from './context';
import { refreshBatch } from './pipeline';

/** SMS (+ email if given) with the bilingual one-time link. The link is rebuilt from its id; it is never stored or queued. */
export async function sendLink(ctx: Ctx, linkId: string, kind: 'consent_invite' | 'reupload_request' | 'reminder') {
  const link = await ctx.db((tx) => tx.consentLink.findUnique({ where: { id: linkId }, include: { subject: { include: { organization: { select: { name: true } } } } } }));
  if (!link || link.usedAt || link.expiresAt < new Date()) return;
  const s = link.subject;
  const url = `${ctx.cfg.webUrl}/c/${consentToken(ctx.cfg.consentLinkSecret, link.id)}`;
  const phone = ctx.crypto.decrypt(s.phoneEnc, aad.phone(s.orgId));
  const vars = { org: s.organization.name, url, name: s.fullName.split(' ')[0] ?? '' };
  const template = kind === 'reupload_request' ? 'reupload_bn_en' : kind === 'reminder' ? 'consent_reminder_bn_en' : 'consent_invite_bn_en';
  const sms = await ctx.adapters.sms.send({ to: phone, templateId: template, vars });
  if (s.email) await ctx.adapters.email.send({ to: s.email, template, vars });
  await ctx.db((tx) => writeAudit(tx, { orgId: s.orgId, actorType: 'system', actorId: null, action: `notification.${kind}`, entityType: 'consent_link', entityId: link.id, after: { channel: s.email ? 'sms+email' : 'sms', provider: sms.provider, messageId: sms.messageId, isMock: sms.isMock } }));
  // Development only: mock providers print the link so the flow can be tested end to end
  if (sms.isMock && process.env.NODE_ENV !== 'production') console.log(`[mock-sms] ${kind} link for subject ${s.id}: ${url}`);
  log({ job: 'notification', kind, linkId });
}

/** Refusal notifies HR (the batch creator) and org admins by email. */
export async function notifyRefusal(ctx: Ctx, caseId: string) {
  const r = await ctx.db(async (tx) => {
    const c = await tx.verificationCase.findUnique({ where: { id: caseId }, include: { certificate: { include: { subject: { include: { batch: true } } } } } });
    if (!c) return null;
    const users = await tx.user.findMany({ where: { orgId: c.orgId, status: 'active', OR: [{ id: c.certificate.subject.batch.createdBy }, { role: 'ORG_ADMIN' }] }, select: { email: true } });
    await refreshBatch(tx, c.id);
    return { c, users };
  });
  if (!r) return;
  for (const u of r.users) await ctx.adapters.email.send({ to: u.email, template: 'hr_consent_refused', vars: { employeeRef: r.c.certificate.subject.employeeRef, batch: r.c.certificate.subject.batch.name } });
  log({ job: 'notification', kind: 'hr_consent_refused', caseId });
}
