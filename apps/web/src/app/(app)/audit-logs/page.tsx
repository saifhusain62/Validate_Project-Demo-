import Link from 'next/link';
import { Download } from 'lucide-react';
import { api } from '@/lib/server/api';
import { Card, Input, PageHeader, Table, Td } from '@/components/ui';
import { fmtDate } from '@/lib/format';

interface Ev { id: string; createdAt: string; actorType: string; actorId: string | null; action: string; entityType: string; entityId: string; before: unknown; after: unknown; reason: string | null; hash: string }

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; batchId?: string; cursor?: string }> }) {
  const sp = await searchParams;
  const filters = Object.fromEntries(Object.entries({ from: sp.from, to: sp.to, batchId: sp.batchId }).filter(([, v]) => v)) as Record<string, string>;
  const data = await api<{ items: Ev[]; nextCursor: string | null }>(`/v1/audit-events?${new URLSearchParams({ limit: '50', ...filters, ...(sp.cursor ? { cursor: sp.cursor } : {}) })}`);
  const me = await api<{ permissions: string[] }>('/v1/me');
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Audit log" subtitle="Append-only and hash-chained. Every state change, document view, export and admin change is recorded."
        actions={me.permissions.includes('audit:export') && <a href={`/download?path=${encodeURIComponent(`/v1/audit-events/export.csv?${new URLSearchParams(filters)}`)}`} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50"><Download className="h-4 w-4" />Export CSV</a>} />
      <Card className="mb-4 p-4">
        <form className="flex flex-wrap items-end gap-3 text-sm">
          <label>From <Input type="date" name="from" defaultValue={sp.from} className="w-40" /></label>
          <label>To <Input type="date" name="to" defaultValue={sp.to} className="w-40" /></label>
          <label>Batch ID <Input name="batchId" defaultValue={sp.batchId} placeholder="optional" className="w-80 font-mono" /></label>
          <button className="rounded-lg bg-navy-900 px-4 py-2 text-white">Filter</button>
        </form>
      </Card>
      <Card>
        <Table head={['Time', 'Actor', 'Action', 'Entity', 'Change', 'Reason']} empty="No events.">
          {data.items.map((e) => (
            <tr key={e.id} className="align-top">
              <Td className="whitespace-nowrap text-xs">{fmtDate(e.createdAt, true)}</Td>
              <Td className="text-xs">{e.actorType}{e.actorId && <p className="font-mono text-slate-500">{e.actorId.slice(0, 8)}</p>}</Td>
              <Td className="font-mono text-xs">{e.action}</Td>
              <Td className="text-xs">{e.entityType}<p className="font-mono text-slate-500">{e.entityId.slice(0, 8)}</p></Td>
              <Td className="max-w-xs text-xs">{e.after ? <code className="break-all text-slate-600">{JSON.stringify(e.after).slice(0, 160)}</code> : '—'}</Td>
              <Td className="max-w-[12rem] text-xs text-slate-600">{e.reason ?? ''}</Td>
            </tr>
          ))}
        </Table>
        {data.nextCursor && <div className="border-t p-3 text-right"><Link className="text-sm text-brand-600" href={`/audit-logs?${new URLSearchParams({ ...filters, cursor: data.nextCursor })}`}>Older →</Link></div>}
      </Card>
    </div>
  );
}
