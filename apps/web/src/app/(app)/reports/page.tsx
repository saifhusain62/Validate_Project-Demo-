import Link from 'next/link';
import { api } from '@/lib/server/api';
import { Card, PageHeader, StatusBadge, Table, Td } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { ReportButton } from '@/components/report-button';

interface Row { id: string; outcome: string; outcomeReason: string; decidedAt: string; state: string; reports: Array<{ id: string; version: number }>;
  certificate: { level: string; issuerRaw: string; subject: { id: string; employeeRef: string; fullName: string; batch: { name: string } } } }

const FILTERS = ['', 'verified', 'not_genuine', 'unable_to_verify', 'consent_refused', 'withdrawn'];

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ outcome?: string; cursor?: string }> }) {
  const { outcome, cursor } = await searchParams;
  const qs = new URLSearchParams({ limit: '50', ...(outcome ? { outcome } : {}), ...(cursor ? { cursor } : {}) });
  const data = await api<{ items: Row[]; nextCursor: string | null }>(`/v1/reports?${qs}`);
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Reports" subtitle="Final outcomes. Each PDF carries a QR code that anyone can scan to confirm the report is genuine — without seeing personal data." />
      <div className="mb-4 flex flex-wrap gap-2">
        {FILTERS.map((f) => <Link key={f} href={f ? `/reports?outcome=${f}` : '/reports'} className={`rounded-full px-3 py-1 text-sm ${outcome === f || (!outcome && !f) ? 'bg-navy-900 text-white' : 'bg-white ring-1 ring-slate-200'}`}>{f ? f.replace(/_/g, ' ') : 'All'}</Link>)}
      </div>
      <Card>
        <Table head={['Employee', 'Batch', 'Certificate', 'Outcome', 'Decided', 'Report']} empty="No final outcomes yet.">
          {data.items.map((r) => (
            <tr key={r.id} className="hover:bg-slate-50">
              <Td><Link className="font-medium text-brand-600 hover:underline" href={`/employees/${r.certificate.subject.id}`}>{r.certificate.subject.fullName}</Link><p className="font-mono text-xs text-slate-500">{r.certificate.subject.employeeRef}</p></Td>
              <Td>{r.certificate.subject.batch.name}</Td>
              <Td className="text-xs">{r.certificate.level}<p className="text-slate-500">{r.certificate.issuerRaw}</p></Td>
              <Td><StatusBadge value={r.outcome} /></Td>
              <Td>{fmtDate(r.decidedAt)}</Td>
              <Td>{r.reports[0] ? <ReportButton caseId={r.id} label={`PDF v${r.reports[0].version}`} /> : <span className="text-xs text-slate-500">{r.state === 'FINAL' ? 'generating…' : '—'}</span>}</Td>
            </tr>
          ))}
        </Table>
        {data.nextCursor && <div className="border-t p-3 text-right"><Link className="text-sm text-brand-600" href={`/reports?${new URLSearchParams({ ...(outcome ? { outcome } : {}), cursor: data.nextCursor })}`}>Next page →</Link></div>}
      </Card>
    </div>
  );
}
