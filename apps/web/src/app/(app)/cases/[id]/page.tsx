import Link from 'next/link';
import { ExternalLink, FileText } from 'lucide-react';
import { OUTCOME_LABELS, REASON_CODES, type Outcome } from '@validate/shared';
import { api } from '@/lib/server/api';
import { Badge, Card, CardHeader, PageHeader, StatusBadge, Table, Td } from '@/components/ui';
import { fmtDate, human } from '@/lib/format';
import { CaseActions, RequestRow } from './case-actions';

export interface CaseDetail {
  id: string; state: string; outcome: Outcome | null; outcomeReason: string | null; outcomeNote: string | null; slaDueAt: string | null; decidedAt: string | null;
  proposedBy: string | null; proposedByName: string | null; approvedByName: string | null; isMine: boolean;
  certificate: { id: string; level: string; issuerRaw: string; issuerId: string | null; rollNo: string | null; registrationNo: string | null; passingYear: number; result: string | null; degreeName: string | null;
    issuer: { id: string; nameEn: string; channel: string; feeBdt: number; avgResponseDays: number; contact: string | null } | null;
    subject: { id: string; employeeRef: string; fullName: string; nameBn: string | null; department: string | null; nidLast4: string; nid: string; dateOfBirth?: string; consentStatus: string; consentAt: string | null; consentVersion: string | null; organization: { name: string }; batch: { name: string } };
    documents: Array<{ id: string; mime: string; pages: number; sizeBytes: number; sha256: string; scanStatus: string; uploadedByType: string; uploadedAt: string; viewUrl: string | null }>;
    checks: Array<{ id: string; type: string; status: string; score: number | null; flags: string[]; provider: string; providerRef: string | null; modelVersion: string | null; isMock: boolean; costBdt: number; createdAt: string }> };
  issuerRequests: Array<{ id: string; channel: string; status: string; sentAt: string | null; responseAt: string | null; result: string | null; issuerReference: string | null; feePaidBdt: number; paymentRef: string | null; followUpCount: number; nextFollowUpAt: string | null; note: string | null; issuer: { nameEn: string; feeBdt: number } }>;
  evidence: Array<{ id: string; type: string; note: string | null; createdAt: string; addedByName: string | null; viewUrl: string | null }>;
  reports: Array<{ id: string; version: number; generatedAt: string; supersededAt: string | null; url: string; verifyToken: string }>;
  timeline: Array<{ id: string; createdAt: string; actorType: string; action: string; reason: string | null }>;
}

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [c, issuers] = await Promise.all([api<CaseDetail>(`/v1/ops/cases/${id}`), api<Array<{ id: string; nameEn: string }>>('/v1/ops/issuer-options').catch(() => [])]);
  const s = c.certificate.subject;
  const doc = c.certificate.documents.find((d) => d.uploadedByType !== 'analyst');
  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader title={s.fullName} subtitle={<span className="flex flex-wrap items-center gap-2"><StatusBadge value={c.state} /> {s.organization.name} · {s.batch.name} · ID {s.employeeRef} · NID <span className="font-mono font-semibold text-slate-800">{s.nid}</span> · SLA {fmtDate(c.slaDueAt, true)}</span>}
        actions={<Link href="/cases" className="text-sm text-brand-600">← Queue</Link>} />

      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Document" />
            <div className="p-5">
              {!doc && <p className="text-sm text-slate-500">No document yet — waiting for the employee upload.</p>}
              {doc && !doc.viewUrl && <p className="text-sm text-slate-500">Document is {doc.scanStatus === 'pending' ? 'being scanned for malware' : doc.scanStatus}.</p>}
              {doc?.viewUrl && (doc.mime === 'application/pdf'
                ? <a href={doc.viewUrl} target="_blank" rel="noopener" className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"><FileText className="h-4 w-4" />Open PDF ({doc.pages} page{doc.pages > 1 ? 's' : ''}) <ExternalLink className="h-3 w-3" /></a>
                // eslint-disable-next-line @next/next/no-img-element
                : <a href={doc.viewUrl} target="_blank" rel="noopener"><img src={doc.viewUrl} alt="Certificate scan" className="max-h-[560px] w-full rounded-lg border object-contain" /></a>)}
              {doc && <p className="mt-2 font-mono text-xs text-slate-500">SHA-256 {doc.sha256.slice(0, 24)}… · uploaded by {doc.uploadedByType.replace('_', ' ')} {fmtDate(doc.uploadedAt, true)} · links expire in 5 min (reload to refresh)</p>}
            </div>
          </Card>

          <Card>
            <CardHeader title="Checks" />
            <Table head={['Check', 'Result', 'Score', 'Flags', 'Provider']} empty="No checks yet.">
              {c.certificate.checks.map((k) => (
                <tr key={k.id} className="align-top">
                  <Td>{human(k.type)}<p className="text-xs text-slate-500">{fmtDate(k.createdAt, true)}</p></Td>
                  <Td><StatusBadge value={k.status} /></Td>
                  <Td className="tabular-nums">{k.score ?? '—'}{k.type === 'identity' && k.score !== null ? '%' : ''}</Td>
                  <Td><span className="flex flex-wrap gap-1">{(k.flags ?? []).map((f) => <Badge key={f} tone="amber">{human(f)}</Badge>)}</span></Td>
                  <Td className="text-xs">{k.provider}{k.isMock && <Badge tone="amber" className="ml-1">mock</Badge>}{k.modelVersion && <p className="text-slate-500">{k.modelVersion}</p>}{k.providerRef && <p className="font-mono text-slate-500">{k.providerRef}</p>}</Td>
                </tr>
              ))}
            </Table>
            <p className="px-5 py-3 text-xs text-slate-500">AI never decides. A flag sends the case to review; “verified” needs AI passed or cleared, identity matched and issuer confirmation.</p>
          </Card>

          <Card>
            <CardHeader title="Issuer requests" />
            <div className="divide-y">
              {c.issuerRequests.length === 0 && <p className="p-5 text-sm text-slate-500">None yet.</p>}
              {c.issuerRequests.map((r) => <RequestRow key={r.id} caseId={c.id} r={r} />)}
            </div>
          </Card>

          <Card>
            <CardHeader title="Evidence" />
            <Table head={['Type', 'Note', 'Added', 'File']} empty="No evidence yet.">
              {c.evidence.map((e) => <tr key={e.id}><Td>{human(e.type)}</Td><Td className="max-w-xs text-sm">{e.note}</Td><Td className="text-xs">{e.addedByName}<p className="text-slate-500">{fmtDate(e.createdAt, true)}</p></Td><Td>{e.viewUrl ? <a className="text-sm text-brand-600" href={e.viewUrl} target="_blank" rel="noopener">View</a> : '—'}</Td></tr>)}
            </Table>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="p-5 text-sm">
            <h2 className="mb-3 font-semibold">Employee &amp; Certificate (claimed)</h2>
            <dl className="grid grid-cols-2 gap-y-2">
              <dt className="text-slate-500">Full NID</dt><dd className="font-mono font-medium">{s.nid}</dd>
              {s.dateOfBirth && <><dt className="text-slate-500">Date of birth</dt><dd>{s.dateOfBirth}</dd></>}
              <dt className="text-slate-500">Level</dt><dd>{c.certificate.level}</dd>
              <dt className="text-slate-500">Issuer</dt><dd>{c.certificate.issuer?.nameEn ?? <span className="text-amber-700">{c.certificate.issuerRaw} — not in directory</span>}</dd>
              <dt className="text-slate-500">Roll / Reg.</dt><dd>{[c.certificate.rollNo, c.certificate.registrationNo].filter(Boolean).join(' / ') || '—'}</dd>
              <dt className="text-slate-500">Year · Result</dt><dd>{c.certificate.passingYear} · {c.certificate.result ?? '—'}</dd>
              <dt className="text-slate-500">Consent</dt><dd><StatusBadge value={s.consentStatus} /> <span className="text-xs text-slate-500">{s.consentVersion} {fmtDate(s.consentAt, true)}</span></dd>
            </dl>
          </Card>

          {c.outcome && (
            <Card className="p-5 text-sm">
              <h2 className="mb-2 font-semibold">{c.state === 'FINAL' ? 'Final outcome' : 'Proposed outcome'}</h2>
              <p className="text-lg font-bold">{OUTCOME_LABELS[c.outcome]?.en}</p>
              <p>{(REASON_CODES[c.outcome] as Record<string, string>)[c.outcomeReason ?? ''] ?? c.outcomeReason}</p>
              {c.outcomeNote && <p className="mt-2 rounded bg-slate-50 p-2 text-slate-700">{c.outcomeNote}</p>}
              <p className="mt-2 text-xs text-slate-500">Proposed by {c.proposedByName ?? (c.proposedBy ? 'analyst' : 'system (SLA)')}{c.approvedByName && ` · approved by ${c.approvedByName} ${fmtDate(c.decidedAt, true)}`}</p>
            </Card>
          )}

          <CaseActions c={c} issuers={issuers} />

          {c.reports.length > 0 && (
            <Card>
              <CardHeader title="Reports" />
              <Table head={['Version', 'Generated', 'Status', '']}>
                {c.reports.map((r) => <tr key={r.id}><Td>v{r.version}</Td><Td className="text-xs">{fmtDate(r.generatedAt, true)}</Td><Td><StatusBadge value={r.supersededAt ? 'superseded' : 'valid'} /></Td><Td><a className="text-sm text-brand-600" href={r.url} target="_blank" rel="noopener">PDF</a> · <a className="text-sm text-brand-600" href={`/verify/${r.verifyToken}`} target="_blank">QR page</a></Td></tr>)}
              </Table>
            </Card>
          )}

          <Card>
            <CardHeader title="Timeline (audit)" />
            <ol className="max-h-96 space-y-2 overflow-y-auto p-5 text-xs">
              {c.timeline.map((t) => <li key={t.id} className="flex gap-2"><span className="w-28 shrink-0 text-slate-500">{fmtDate(t.createdAt, true)}</span><span><span className="font-mono">{t.action}</span> <span className="text-slate-500">({t.actorType})</span>{t.reason && <span className="block text-slate-600">“{t.reason}”</span>}</span></li>)}
            </ol>
          </Card>
        </div>
      </div>
    </div>
  );
}
