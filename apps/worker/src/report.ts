import { newVerifyToken, renderCaseReport, writeAudit } from '@validate/core';
import { AI_DECISION_USER_ID, OUTCOME_LABELS, REASON_CODES, type Outcome } from '@validate/shared';
import { type Ctx, log } from './context';
import { refreshBatch } from './pipeline';

const initials = (name?: string | null) => (name ?? '?').split(/\s+/).map((p) => p[0]?.toUpperCase()).join('');

/** Per-employee PDF with QR (M8). Re-issuing creates a new version; the old QR shows "superseded". Also writes the usage record (M9). */
export async function generateReport(ctx: Ctx, caseId: string) {
  const c = await ctx.db((tx) => tx.verificationCase.findUnique({ where: { id: caseId }, include: {
    certificate: { include: { subject: { include: { organization: true } }, issuer: true, checks: { orderBy: { createdAt: 'asc' } } } },
    issuerRequests: { include: { issuer: true } }, evidence: true, reports: { orderBy: { version: 'desc' }, take: 1 },
  } }));
  if (!c || c.state !== 'FINAL' || !c.outcome || !c.decidedAt) return;
  const latest = c.reports[0];
  if (latest && latest.generatedAt >= c.decidedAt) return; // already generated for this decision

  const users = await ctx.db((tx) => tx.user.findMany({ where: { id: { in: [c.proposedBy, c.approvedBy].filter(Boolean) as string[] } }, select: { id: true, name: true } }));
  const version = (latest?.version ?? 0) + 1;
  const verifyToken = newVerifyToken();
  const reportId = crypto.randomUUID();
  const s = c.certificate.subject;
  const outcome = c.outcome as Outcome;
  const reasons = REASON_CODES[outcome] as Record<string, string>;
  const pdf = await renderCaseReport({
    reportId, version, organization: s.organization.name,
    subject: { name: s.fullName, employeeRef: s.employeeRef, nidLast4: s.nidLast4, department: s.department },
    certificate: { level: c.certificate.level, issuer: c.certificate.issuer?.nameEn ?? c.certificate.issuerRaw, rollNo: c.certificate.rollNo, registrationNo: c.certificate.registrationNo, passingYear: c.certificate.passingYear, result: c.certificate.result },
    checks: c.certificate.checks.filter((k) => k.status !== 'error').map((k) => ({ type: k.type, status: k.status, provider: k.provider, isMock: k.isMock, completedAt: k.completedAt, summary: k.type === 'ai_document' ? `risk score ${k.score ?? '-'}${k.providerRef ? ` — ${k.providerRef.slice(0, 160)}` : ''}` : k.type === 'identity' ? `name similarity ${k.score ?? '-'}%` : k.providerRef ? `ref ${k.providerRef}` : undefined })),
    issuerEvidence: [
      ...c.issuerRequests.filter((r) => r.result).map((r) => `${r.issuer.nameEn}: ${r.result} (${r.channel}${r.issuerReference ? `, ref ${r.issuerReference}` : ''}${r.responseAt ? `, ${r.responseAt.toISOString().slice(0, 10)}` : ''})`),
      ...c.evidence.map((e) => `${e.type.replace('_', ' ')} added ${e.createdAt.toISOString().slice(0, 10)}`),
    ],
    outcome, outcomeLabel: OUTCOME_LABELS[outcome]?.en ?? outcome, outcomeReason: reasons[c.outcomeReason ?? ''] ?? c.outcomeReason ?? '',
    analysts: c.approvedBy === AI_DECISION_USER_ID
      ? { proposedBy: '-', approvedBy: 'AI model (automatic decision)' }
      : { proposedBy: initials(users.find((u) => u.id === c.proposedBy)?.name), approvedBy: initials(users.find((u) => u.id === c.approvedBy)?.name) },
    decidedAt: c.decidedAt, generatedAt: new Date(), verifyUrl: `${ctx.cfg.webUrl}/verify/${verifyToken}`,
  });
  const pdfKey = `orgs/${c.orgId}/reports/${reportId}-v${version}.pdf`;
  const { sha256 } = await ctx.storage.put(pdfKey, pdf, 'application/pdf');
  await ctx.db(async (tx) => {
    if (latest) await tx.report.update({ where: { id: latest.id }, data: { supersededAt: new Date() } });
    await tx.report.create({ data: { id: reportId, orgId: c.orgId, caseId: c.id, version, pdfKey, sha256, verifyToken } });
    await writeAudit(tx, { orgId: c.orgId, actorType: 'system', actorId: null, action: 'report.generated', entityType: 'report', entityId: reportId, after: { caseId: c.id, version, sha256, supersedes: latest?.id ?? null } });
    // Usage is written once per case when it reaches its final outcome
    const passThrough = c.issuerRequests.reduce((sum, r) => sum + r.feePaidBdt, 0);
    const exists = await tx.usageRecord.findUnique({ where: { caseId: c.id } });
    if (!exists) {
      const u = await tx.usageRecord.create({ data: { orgId: c.orgId, caseId: c.id, event: 'case_final', unitPriceBdt: s.organization.pricePerCheckBdt, passThroughBdt: passThrough } });
      await writeAudit(tx, { orgId: c.orgId, actorType: 'system', actorId: null, action: 'usage.recorded', entityType: 'usage_record', entityId: u.id, after: { unitPriceBdt: u.unitPriceBdt, passThroughBdt: u.passThroughBdt } });
    }
    await refreshBatch(tx, c.id);
  });
  log({ job: 'pdf-report', caseId, version });
}
