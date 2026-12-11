import Link from 'next/link';
import { Download } from 'lucide-react';
import { api } from '@/lib/server/api';
import { Badge, Card, CardHeader, PageHeader, Stat, StatusBadge, Table, Td } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { BatchActions } from './batch-actions';

interface Issue { row: number; field: string; code: string; message: string }
interface Validation { fileName: string; uploadedAt: string; totalRows: number; validRows: number; errorRows: number; warningRows: number; errors: Issue[]; warnings: Issue[] }
interface Batch { id: string; name: string; status: string; subjects: number; cases: number; byState: Record<string, number>; byOutcome: Record<string, number>; overdue: number; validation: Validation | null; createdAt: string; submittedAt: string | null }
interface Subject { id: string; employeeRef: string; fullName: string; department: string | null; nidLast4: string; consentStatus: string; consentUrl: string | null; certificate: { level: string; issuer: string; passingYear: number; documents: number } | null; status: string; outcome: string | null }

export default async function BatchPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ search?: string }> }) {
  const { id } = await params;
  const { search } = await searchParams;
  const [b, me, subjects] = await Promise.all([
    api<Batch>(`/v1/batches/${id}`),
    api<{ permissions: string[] }>('/v1/me'),
    api<{ items: Subject[] }>(`/v1/batches/${id}/subjects?limit=100${search ? `&search=${encodeURIComponent(search)}` : ''}`),
  ]);
  const canEdit = me.permissions.includes('batch:create') && b.status === 'draft';
  const v = b.validation;
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title={b.name} subtitle={<span className="flex items-center gap-2">Status <StatusBadge value={b.status} /> · created {fmtDate(b.createdAt)}{b.submittedAt && ` · submitted ${fmtDate(b.submittedAt)}`}</span>}
        actions={<>
          {me.permissions.includes('export:results') && b.status !== 'draft' && <a className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50" href={`/download?path=/v1/batches/${b.id}/export.csv`}><Download className="h-4 w-4" />Results CSV</a>}
          {me.permissions.includes('audit:export') && <a className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50" href={`/download?path=${encodeURIComponent(`/v1/audit-events/export.csv?batchId=${b.id}`)}`}><Download className="h-4 w-4" />Audit export</a>}
        </>} />

      {b.status !== 'draft' && (
        <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Employees" value={b.subjects} />
          <Stat label="Awaiting consent" value={b.byState.awaiting_consent ?? 0} />
          <Stat label="In progress" value={b.byState.in_progress ?? 0} tone="blue" />
          <Stat label="Verified" value={b.byOutcome.verified ?? 0} tone="green" />
          <Stat label="Not genuine" value={b.byOutcome.not_genuine ?? 0} tone="red" />
          <Stat label="Past SLA" value={b.overdue} tone={b.overdue ? 'amber' : 'slate'} />
        </div>
      )}

      {b.status === 'consenting' && (
        <div role="status" className="rounded-xl border border-brand-100 bg-brand-50 p-4 text-sm text-navy-900">
          Batch submitted — {b.cases} case(s) opened and consent links sent by SMS (and email where given). Reminders go out on days 2 and 5; links expire after 7 days.
        </div>
      )}
      {canEdit && <BatchActions batchId={b.id} hasRows={b.subjects > 0} />}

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

      <Card>
        <CardHeader title={`Employees (${b.subjects})`} action={
          <form className="flex gap-2"><input name="search" defaultValue={search} placeholder="Search name or ID" className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm" /></form>
        } />
        <div className="mt-3">
          <Table head={['Employee ID', 'Name', 'NID', 'Certificate', 'Scan', 'Consent', 'Submit link', 'Status', 'Outcome']} empty="Upload a staff list to add employees.">
            {subjects.items.map((s) => (
              <tr key={s.id} className="hover:bg-slate-50">
                <Td className="font-mono text-xs">{s.employeeRef}</Td>
                <Td><Link href={`/employees/${s.id}`} className="font-medium text-brand-600 hover:underline">{s.fullName}</Link>{s.department && <p className="text-xs text-slate-500">{s.department}</p>}</Td>
                <Td className="font-mono text-xs">••••{s.nidLast4}</Td>
                <Td className="text-xs">{s.certificate ? <>{s.certificate.level} · {s.certificate.passingYear}<p className="text-slate-500">{s.certificate.issuer}</p></> : '—'}</Td>
                <Td>{s.certificate?.documents ? <Badge tone="green">uploaded</Badge> : <Badge>none</Badge>}</Td>
                <Td><StatusBadge value={s.consentStatus} /></Td>
                <Td>{s.consentUrl ? <a href={s.consentUrl} target="_blank" rel="noopener" className="text-xs font-medium text-brand-600 hover:underline">Submit link ↗</a> : <span className="text-xs text-slate-400">—</span>}</Td>
                <Td><StatusBadge value={s.status} /></Td>
                <Td><StatusBadge value={s.outcome} /></Td>
              </tr>
            ))}
          </Table>
        </div>
      </Card>
    </div>
  );
}
