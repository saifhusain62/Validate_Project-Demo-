import Link from 'next/link';
import { Download } from 'lucide-react';
import { api } from '@/lib/server/api';
import { Badge, Card, CardHeader, PageHeader, Stat, StatusBadge, Table, Td } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { BatchActions } from './batch-actions';

interface Issue { row: number; field: string; code: string; message: string }
interface Validation { fileName: string; uploadedAt: string; totalRows: number; validRows: number; errorRows: number; warningRows: number; errors: Issue[]; warnings: Issue[] }
interface Batch { id: string; name: string; status: string; subjects: number; cases: number; byState: Record<string, number>; byOutcome: Record<string, number>; overdue: number; validation: Validation | null; createdAt: string; submittedAt: string | null }
interface AiResult { verdict: string; confidence: number | null; riskScore: number | null; reason: string | null; signals: string[]; flagged: boolean }
interface Subject { id: string; employeeRef: string; fullName: string; department: string | null; nidLast4: string; consentStatus: string; consentUrl: string | null; certificate: { level: string; issuer: string; passingYear: number; documents: number } | null; caseId: string | null; status: string; outcome: string | null; ai: AiResult | null }

/** One word per employee for the filter and the colour: genuine, fraud, review, checking, waiting. */
function verdictOf(s: Subject): 'genuine' | 'fraud' | 'review' | 'checking' | 'waiting' {
  if (s.outcome === 'verified') return 'genuine';
  if (s.outcome === 'not_genuine') return 'fraud';
  if (s.outcome) return 'review';
  if (s.status === 'needs_review') return 'review';
  if (s.status === 'checking') return 'checking';
  return 'waiting';
}
const VERDICT: Record<ReturnType<typeof verdictOf>, { label: string; tone: 'green' | 'red' | 'amber' | 'blue' | 'slate' }> = {
  genuine: { label: 'Genuine', tone: 'green' }, fraud: { label: 'Fraud', tone: 'red' }, review: { label: 'Needs review', tone: 'amber' },
  checking: { label: 'Checking…', tone: 'blue' }, waiting: { label: 'Waiting', tone: 'slate' },
};
const FILTERS = [['all', 'All'], ['fraud', 'Fraud'], ['genuine', 'Genuine'], ['review', 'Needs review'], ['checking', 'Checking'], ['waiting', 'Waiting']] as const;

export default async function BatchPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ search?: string; show?: string }> }) {
  const { id } = await params;
  const { search, show = 'all' } = await searchParams;
  const [b, me, subjects] = await Promise.all([
    api<Batch>(`/v1/batches/${id}`),
    api<{ permissions: string[] }>('/v1/me'),
    api<{ items: Subject[] }>(`/v1/batches/${id}/subjects?limit=100${search ? `&search=${encodeURIComponent(search)}` : ''}`),
  ]);
  const canEdit = me.permissions.includes('batch:create') && b.status === 'draft';
  const v = b.validation;
  const validation = (
    <>
      {v && (
          <Card>
            <CardHeader title="Validation report" action={<a className="text-sm font-medium text-brand-600 hover:underline" href={`/download?path=/v1/batches/${b.id}/validation.csv`}>Download CSV</a>} />
            <div className="grid gap-4 p-5 sm:grid-cols-4">
              <Stat label="Rows in file" value={v.totalRows} />
              <Stat label="Imported" value={v.validRows} tone="green" />
              <Stat label="Rejected (errors)" value={v.errorRows} tone={v.errorRows ? 'red' : 'slate'} />
              <Stat label="Imported with warnings" value={v.warningRows} tone={v.warningRows ? 'amber' : 'slate'} />
            </div>
            {(v.errors.length > 0 || v.warnings.length > 0) && (
              <div className="max-h-80 overflow-y-auto border-t border-slate-100">
                <Table head={['Row', 'Type', 'Field', 'Problem']}>
                  {[...v.errors.map((e) => ({ ...e, t: 'error' })), ...v.warnings.map((w) => ({ ...w, t: 'warning' }))].sort((a, z) => a.row - z.row).slice(0, 300).map((e, i) => (
                    <tr key={i}><Td className="tabular-nums">{e.row}</Td><Td><Badge tone={e.t === 'error' ? 'red' : 'amber'}>{e.t}</Badge></Td><Td className="font-mono text-xs">{e.field}</Td><Td>{e.message}</Td></tr>
                  ))}
                </Table>
              </div>
            )}
            <p className="px-5 py-3 text-xs text-slate-500">The report lists rows and fields only — never the values you uploaded. Fix the file and upload again to replace this draft.</p>
          </Card>
        )}
  
      </>
  );
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title={b.name} subtitle={<span className="flex items-center gap-2">Status <StatusBadge value={b.status} /> · created {fmtDate(b.createdAt)}{b.submittedAt && ` · submitted ${fmtDate(b.submittedAt)}`}</span>}
        actions={<>
          {me.permissions.includes('export:results') && b.status !== 'draft' && <a className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50" href={`/download?path=/v1/batches/${b.id}/export.csv`}><Download className="h-4 w-4" />Results CSV</a>}
          {me.permissions.includes('audit:export') && <a className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50" href={`/download?path=${encodeURIComponent(`/v1/audit-events/export.csv?batchId=${b.id}`)}`}><Download className="h-4 w-4" />Audit export</a>}
        </>} />

      {b.status !== 'draft' && (
        <div className="space-y-3">
          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Employees" value={b.subjects} />
            <Stat label="Genuine" value={b.byOutcome.verified ?? 0} tone="green" />
            <Stat label="Fraud" value={b.byOutcome.not_genuine ?? 0} tone="red" />
            <Stat label="Needs review" value={b.byState.needs_review ?? 0} tone="amber" />
            <Stat label="Checking now" value={b.byState.checking ?? 0} tone="blue" />
            <Stat label="Waiting (consent / scan)" value={b.byState.awaiting_consent ?? 0} />
          </div>
          {b.cases > 0 && (() => {
            const g = b.byOutcome.verified ?? 0, f = b.byOutcome.not_genuine ?? 0, r = b.byState.needs_review ?? 0;
            const pct = (n: number) => `${(n / b.cases) * 100}%`;
            return (
              <div aria-label="Results so far" className="flex h-3 overflow-hidden rounded-full bg-slate-100">
                <div className="bg-emerald-500" style={{ width: pct(g) }} title={`${g} genuine`} />
                <div className="bg-red-500" style={{ width: pct(f) }} title={`${f} fraud`} />
                <div className="bg-amber-400" style={{ width: pct(r) }} title={`${r} needs review`} />
              </div>
            );
          })()}
          {(b.byState.checking ?? 0) > 0 && <p className="text-xs text-slate-500">The AI reads one certificate at a time (about 30 seconds each). Refresh to see new results.</p>}
        </div>
      )}

      {b.status === 'consenting' && (
        <div role="status" className="rounded-xl border border-brand-100 bg-brand-50 p-4 text-sm text-navy-900">
          Batch submitted — {b.cases} case(s) opened. Employees without consent or a scan get a link by SMS (and email where given); reminders go out on days 2 and 5, links expire after 7 days.
        </div>
      )}
      {canEdit && <BatchActions batchId={b.id} hasRows={b.subjects > 0} />}

      {b.status === 'draft' && validation}
      <Card>
        <CardHeader title={`Employees (${b.subjects})`} action={
          <form className="flex gap-2"><input type="hidden" name="show" value={show} /><input name="search" defaultValue={search} placeholder="Search name or ID" className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm" /></form>
        } />
        {b.status !== 'draft' && (
          <nav aria-label="Filter by result" className="flex flex-wrap gap-2 px-5 pt-3">
            {FILTERS.map(([key, label]) => {
              const n = key === 'all' ? subjects.items.length : subjects.items.filter((s) => verdictOf(s) === key).length;
              return (
                <Link key={key} href={`/batches/${b.id}?show=${key}${search ? `&search=${encodeURIComponent(search)}` : ''}`}
                  className={`rounded-full border px-3 py-1 text-xs font-medium ${show === key ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
                  {label} ({n})
                </Link>
              );
            })}
          </nav>
        )}
        <div className="mt-3">
          <Table head={['Employee ID', 'Name', 'Certificate', 'Scan', 'Result', 'AI finding', 'Link']} empty={b.status === 'draft' ? 'Upload a staff list to add employees.' : 'No employees match this filter.'}>
            {subjects.items.filter((s) => show === 'all' || verdictOf(s) === show).map((s) => {
              const v = VERDICT[verdictOf(s)];
              return (
                <tr key={s.id} className="hover:bg-slate-50">
                  <Td className="font-mono text-xs">{s.employeeRef}</Td>
                  <Td><Link href={`/employees/${s.id}`} className="font-medium text-brand-600 hover:underline">{s.fullName}</Link><p className="text-xs text-slate-500">{s.department ? `${s.department} · ` : ''}NID ••••{s.nidLast4}</p></Td>
                  <Td className="text-xs">{s.certificate ? <>{s.certificate.level} · {s.certificate.passingYear}<p className="text-slate-500">{s.certificate.issuer}</p></> : '—'}</Td>
                  <Td>{s.certificate?.documents ? <Badge tone="green">uploaded</Badge> : <Badge>none</Badge>}</Td>
                  <Td><Badge tone={v.tone}>{v.label}</Badge>{s.outcome && s.ai && s.ai.verdict !== 'unsure' && <p className="mt-1 text-[11px] text-slate-500">decided by AI</p>}</Td>
                  <Td className="max-w-sm text-xs">
                    {s.ai ? (
                      <>
                        <p className="font-medium text-slate-700">AI: {s.ai.verdict}{s.ai.confidence !== null && ` · ${s.ai.confidence}% sure`}</p>
                        {s.ai.reason && <p className="mt-0.5 line-clamp-2 text-slate-500" title={s.ai.reason}>{s.ai.reason}</p>}
                        {s.ai.signals.length > 0 && <p className="mt-1 flex flex-wrap gap-1">{s.ai.signals.map((f) => <Badge key={f} tone="amber">{f.replace('ai_field_mismatch_', 'differs: ').replace(/_/g, ' ')}</Badge>)}</p>}
                      </>
                    ) : <span className="text-slate-400">—</span>}
                  </Td>
                  <Td>{s.consentUrl ? <a href={s.consentUrl} target="_blank" rel="noopener" className="text-xs font-medium text-brand-600 hover:underline">Submit link ↗</a> : <span className="text-xs text-slate-400">—</span>}</Td>
                </tr>
              );
            })}
          </Table>
        </div>
      </Card>
      {b.status !== 'draft' && validation}
    </div>
  );
}
