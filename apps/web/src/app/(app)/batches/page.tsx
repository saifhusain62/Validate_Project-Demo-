import Link from 'next/link';
import { Download } from 'lucide-react';
import { api } from '@/lib/server/api';
import { Card, PageHeader, StatusBadge, Table, Td } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { CreateBatchForm } from './create-form';

interface Batch { id: string; name: string; status: string; subjects: number; createdAt: string; submittedAt: string | null; targetDate: string | null }

export default async function BatchesPage() {
  const me = await api<{ permissions: string[] }>('/v1/me');
  const { items } = await api<{ items: Batch[] }>('/v1/batches?limit=100');
  const canCreate = me.permissions.includes('batch:create');
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Batches" subtitle="One upload = one batch. Upload a staff list, review the validation report, then submit to send consent links."
        actions={canCreate && <a className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50" href="/download?path=/v1/batches/template.csv"><Download className="h-4 w-4" />CSV template</a>} />
      {canCreate && <Card className="mb-6 p-5"><CreateBatchForm /></Card>}
      <Card>
        <Table head={['Batch', 'Status', 'Employees', 'Created', 'Submitted', 'Target date']} empty="No batches yet.">
          {items.map((b) => (
            <tr key={b.id} className="hover:bg-slate-50">
              <Td><Link className="font-medium text-brand-600 hover:underline" href={`/batches/${b.id}`}>{b.name}</Link></Td>
              <Td><StatusBadge value={b.status} /></Td>
              <Td className="tabular-nums">{b.subjects}</Td>
              <Td>{fmtDate(b.createdAt)}</Td>
              <Td>{fmtDate(b.submittedAt)}</Td>
              <Td>{fmtDate(b.targetDate)}</Td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
