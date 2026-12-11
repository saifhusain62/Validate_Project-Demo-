import Link from 'next/link';
import { OUTCOME_LABELS, REASON_CODES, type Outcome } from '@validate/shared';
import { api } from '@/lib/server/api';
import { Badge, Card, CardHeader, PageHeader, StatusBadge, Table, Td } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { ReportButton } from '@/components/report-button';

interface Subject {
  id: string; employeeRef: string; fullName: string; nameBn: string | null; department: string | null; nidLast4: string; consentStatus: string; consentAt: string | null; batchId: string; batch: { name: string };
  certificates: Array<{ id: string; level: string; issuerRaw: string; rollNo: string | null; registrationNo: string | null; passingYear: number; result: string | null; issuer: { nameEn: string } | null;
    checks: Array<{ type: string; status: string; isMock: boolean; completedAt: string | null }>; documents: Array<{ id: string; uploadedByType: string; uploadedAt: string; scanStatus: string }>;
    case: { id: string; status: string; outcome: Outcome | null; outcomeReason: string | null; decidedAt: string | null; report: { id: string; version: number } | null } | null }>;
}

export default async function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await api<Subject>(`/v1/subjects/${id}`);
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader title={s.fullName} subtitle={<>{s.nameBn && <span className="mr-2">{s.nameBn} ·</span>}ID {s.employeeRef} · NID ••••{s.nidLast4} · batch <Link className="text-brand-600 hover:underline" href={`/batches/${s.batchId}`}>{s.batch.name}</Link></>} />
      <Card className="p-5">
        <div className="flex flex-wrap gap-6 text-sm">
          <div><p className="text-slate-500">Consent</p><StatusBadge value={s.consentStatus} />{s.consentAt && <p className="mt-1 text-xs text-slate-500">{fmtDate(s.consentAt, true)}</p>}</div>
          {s.department && <div><p className="text-slate-500">Department</p><p className="font-medium">{s.department}</p></div>}
        </div>
      </Card>
      {s.certificates.map((c) => (
        <Card key={c.id}>
          <CardHeader title={`${c.level} — ${c.issuer?.nameEn ?? c.issuerRaw}`} action={c.case?.report && <ReportButton caseId={c.case.id} label={`Report v${c.case.report.version}`} />} />
          <div className="grid gap-4 p-5 sm:grid-cols-4 text-sm">
            <div><p className="text-slate-500">Passing year</p><p className="font-medium">{c.passingYear}</p></div>
            <div><p className="text-slate-500">Roll / Reg.</p><p className="font-medium">{[c.rollNo, c.registrationNo].filter(Boolean).join(' / ') || '—'}</p></div>
            <div><p className="text-slate-500">Result</p><p className="font-medium">{c.result ?? '—'}</p></div>
            <div><p className="text-slate-500">Status</p><StatusBadge value={c.case?.status} /></div>
          </div>
          {c.case?.outcome && (
            <div className={`mx-5 mb-5 rounded-xl p-4 ${c.case.outcome === 'verified' ? 'bg-emerald-50' : c.case.outcome === 'not_genuine' ? 'bg-red-50' : 'bg-amber-50'}`}>
              <p className="text-lg font-bold">{OUTCOME_LABELS[c.case.outcome]?.en}</p>
              <p className="text-sm">{(REASON_CODES[c.case.outcome] as Record<string, string>)[c.case.outcomeReason ?? ''] ?? c.case.outcomeReason}</p>
              <p className="mt-1 text-xs text-slate-600">Decided {fmtDate(c.case.decidedAt, true)} by two Relyn analysts</p>
            </div>
          )}
          <div className="border-t border-slate-100">
            <Table head={['Check', 'Status', 'Completed']} empty="Checks start after consent.">
              {c.checks.map((k, i) => (
                <tr key={i}><Td>{k.type.replace('_', ' ')}{k.isMock && <Badge tone="amber" className="ml-2">simulated</Badge>}</Td><Td><StatusBadge value={k.status} /></Td><Td>{fmtDate(k.completedAt, true)}</Td></tr>
              ))}
            </Table>
          </div>
          <p className="px-5 py-3 text-xs text-slate-500">{c.documents.length} document(s) on file. Risk scores and analyst notes are kept internal until a decision is approved.</p>
        </Card>
      ))}
    </div>
  );
}
