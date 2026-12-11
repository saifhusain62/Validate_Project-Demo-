import Link from 'next/link';
import { api } from '@/lib/server/api';
import { Badge, Card, PageHeader, Select, Stat, StatusBadge, Table, Td } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { PreviewButton } from './preview-button';

interface Item { id: string; state: string; slaDueAt: string | null; outcome: string | null; proposedBy: string | null; previewUrl: string | null; previewMime: string | null;
  certificate: { level: string; passingYear: number; issuerRaw: string; issuer: { nameEn: string } | null; subject: { employeeRef: string; fullName: string; nidLast4: string; organization: { name: string } }; checks: Array<{ score: number | null; flags: string[]; status: string }> } }
interface Queue { items: Item[]; nextCursor: string | null; counts: Record<string, number>; overdue: number; orgs: Array<{ id: string; name: string }> }

const STATES = ['', 'AI_CHECK', 'IN_REVIEW', 'ISSUER_PENDING', 'OUTCOME_PROPOSED', 'AWAITING_CONSENT', 'FINAL', 'CONSENT_REFUSED', 'WITHDRAWN'];

export default async function QueuePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const params = Object.fromEntries(Object.entries({ state: sp.state, orgId: sp.orgId, overdue: sp.overdue, cursor: sp.cursor }).filter(([, v]) => v)) as Record<string, string>;
  const q = await api<Queue>(`/v1/ops/queue?${new URLSearchParams({ limit: '50', ...params })}`);
  const now = Date.now();
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Case queue" subtitle="Ordered by SLA due date. AI scores are risk indicators only — every outcome needs evidence and a second analyst." />
      <div className="mb-5 grid gap-4 sm:grid-cols-5">
        <Stat label="AI check" value={q.counts.AI_CHECK ?? 0} />
        <Stat label="In review" value={q.counts.IN_REVIEW ?? 0} tone="amber" />
        <Stat label="Waiting for issuer" value={q.counts.ISSUER_PENDING ?? 0} tone="blue" />
        <Stat label="Needs approval" value={q.counts.OUTCOME_PROPOSED ?? 0} />
        <Stat label="Past SLA" value={q.overdue} tone={q.overdue ? 'red' : 'slate'} />
      </div>
      <Card className="mb-4 p-4">
        <form className="flex flex-wrap items-end gap-3 text-sm">
          <label>State <Select name="state" defaultValue={sp.state} className="w-48">{STATES.map((s) => <option key={s} value={s}>{s ? s.replace(/_/g, ' ').toLowerCase() : 'all certificates'}</option>)}</Select></label>
          <label>Organisation <Select name="orgId" defaultValue={sp.orgId} className="w-64"><option value="">all</option>{q.orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></label>
          <label className="flex items-center gap-2 pb-2"><input type="checkbox" name="overdue" value="true" defaultChecked={sp.overdue === 'true'} /> overdue only</label>
          <button className="rounded-lg bg-navy-900 px-4 py-2 text-white">Filter</button>
        </form>
      </Card>
      <Card>
        <Table head={['Employee', 'Organisation', 'Certificate', 'State', 'AI score / flags', 'Preview', 'SLA due']} empty="Queue is empty.">
          {q.items.map((c) => {
            const ai = c.certificate.checks[0];
            const late = c.slaDueAt && new Date(c.slaDueAt).getTime() < now;
            return (
              <tr key={c.id} className="hover:bg-slate-50">
                <Td><Link className="font-medium text-brand-600 hover:underline" href={`/cases/${c.id}`}>{c.certificate.subject.fullName}</Link><p className="font-mono text-xs text-slate-500">{c.certificate.subject.employeeRef} · NID ••••{c.certificate.subject.nidLast4}</p></Td>
                <Td className="text-xs">{c.certificate.subject.organization.name}</Td>
                <Td className="text-xs">{c.certificate.level} · {c.certificate.passingYear}<p className="text-slate-500">{c.certificate.issuer?.nameEn ?? <span className="text-amber-700">{c.certificate.issuerRaw} (unmatched)</span>}</p></Td>
                <Td>
                  {c.state === 'OUTCOME_PROPOSED' ? (
                    <span className="flex flex-wrap items-center gap-1">
                      <Badge tone="amber">Proposed</Badge>
                      {c.outcome && <StatusBadge value={c.outcome} />}
                    </span>
                  ) : (
                    <StatusBadge value={c.state} />
                  )}
                </Td>
                <Td>{ai ? <span className="flex flex-wrap items-center gap-1"><Badge tone={ai.status === 'flagged' ? 'amber' : 'green'}>{ai.score ?? '—'}</Badge>{(ai.flags ?? []).slice(0, 2).map((f) => <Badge key={f}>{f.replace(/_/g, ' ')}</Badge>)}</span> : <span className="text-xs text-slate-400">—</span>}</Td>
                <Td>{c.previewUrl ? <PreviewButton url={c.previewUrl} mime={c.previewMime} title={c.certificate.subject.fullName} subtitle={`${c.certificate.level} · ${c.certificate.passingYear} · ${c.certificate.issuer?.nameEn ?? c.certificate.issuerRaw}`} /> : <span className="text-xs text-slate-400">—</span>}</Td>
                <Td className={late ? 'font-semibold text-red-600' : ''}>{fmtDate(c.slaDueAt, true)}</Td>
              </tr>
            );
          })}
        </Table>
        {q.nextCursor && <div className="border-t p-3 text-right"><Link className="text-sm text-brand-600" href={`/cases?${new URLSearchParams({ ...params, cursor: q.nextCursor })}`}>Next →</Link></div>}
      </Card>
    </div>
  );
}
