import Link from 'next/link';
import { api } from '@/lib/server/api';
import { Card, PageHeader, StatusBadge, Table, Td } from '@/components/ui';

interface Row { id: string; employeeRef: string; fullName: string; department: string | null; nidLast4: string; consentStatus: string; batch: { id: string; name: string }; level?: string; issuer?: string; status: string; outcome: string | null }

export default async function EmployeesPage({ searchParams }: { searchParams: Promise<{ search?: string; cursor?: string }> }) {
  const { search, cursor } = await searchParams;
  const qs = new URLSearchParams({ limit: '50', ...(search ? { search } : {}), ...(cursor ? { cursor } : {}) });
  const data = await api<{ items: Row[]; nextCursor: string | null }>(`/v1/subjects?${qs}`);
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Employees" subtitle="Everyone submitted for verification by your organisation." actions={
        <form><input name="search" defaultValue={search} placeholder="Name, employee ID or last 4 NID digits" className="w-72 rounded-lg border border-slate-300 px-3 py-2 text-sm" /></form>
      } />
      <Card>
        <Table head={['Employee', 'ID', 'NID', 'Batch', 'Certificate', 'Consent', 'Status', 'Outcome']} empty={search ? 'No match.' : 'No employees yet.'}>
          {data.items.map((s) => (
            <tr key={s.id} className="hover:bg-slate-50">
              <Td><Link className="font-medium text-brand-600 hover:underline" href={`/employees/${s.id}`}>{s.fullName}</Link>{s.department && <p className="text-xs text-slate-500">{s.department}</p>}</Td>
              <Td className="font-mono text-xs">{s.employeeRef}</Td>
              <Td className="font-mono text-xs">••••{s.nidLast4}</Td>
              <Td><Link className="text-sm hover:underline" href={`/batches/${s.batch.id}`}>{s.batch.name}</Link></Td>
              <Td className="text-xs">{s.level}<p className="text-slate-500">{s.issuer}</p></Td>
              <Td><StatusBadge value={s.consentStatus} /></Td>
              <Td><StatusBadge value={s.status} /></Td>
              <Td><StatusBadge value={s.outcome} /></Td>
            </tr>
          ))}
        </Table>
        {data.nextCursor && <div className="border-t border-slate-100 p-3 text-right"><Link className="text-sm font-medium text-brand-600" href={`/employees?${new URLSearchParams({ ...(search ? { search } : {}), cursor: data.nextCursor })}`}>Next page →</Link></div>}
      </Card>
    </div>
  );
}
