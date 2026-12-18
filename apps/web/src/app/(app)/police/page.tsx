import Link from 'next/link';
import { Card, CardHeader, PageHeader, Stat, Table, Td } from '@/components/ui';
import { api } from '@/lib/server/api';
import { fmtDate } from '@/lib/format';
import { KycBadge, type KycSummary } from '../kyc/shared';

export const dynamic = 'force-dynamic';

const FILTERS = [['', 'All'], ['sent_to_police', 'Waiting'], ['police_verified', 'Verified'], ['police_rejected', 'Rejected']] as const;

export default async function PolicePage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status = '' } = await searchParams;
  const data = await api<{ items: KycSummary[]; counts: Record<string, number> }>(`/v1/police/applications${status ? `?status=${status}` : ''}`);
  const c = data.counts;
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title="Police verification" subtitle="New bank customers whose NID already matched. Open one to see the details and the NID card, then verify or reject." />
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Waiting for you" value={c.sent_to_police ?? 0} tone="amber" />
        <Stat label="Verified" value={c.police_verified ?? 0} tone="green" />
        <Stat label="Rejected" value={c.police_rejected ?? 0} tone="red" />
      </div>
      <Card>
        <CardHeader title="Applications" />
        <nav aria-label="Filter" className="flex flex-wrap gap-2 px-5 pt-3">
          {FILTERS.map(([key, label]) => (
            <Link key={key || 'all'} href={key ? `/police?status=${key}` : '/police'}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${status === key ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>{label}</Link>
          ))}
        </nav>
        <div className="mt-3">
          <Table head={['Customer', 'Bank', 'NID', 'Status', 'Sent', 'Decided']} empty="Nothing here yet.">
            {data.items.map((a) => (
              <tr key={a.id} className="hover:bg-slate-50">
                <Td><Link href={`/police/${a.id}`} className="font-medium text-brand-600 hover:underline">{a.fullName}</Link></Td>
                <Td className="text-sm">{a.bank ?? '—'}</Td>
                <Td className="font-mono text-xs">••••{a.nidLast4}</Td>
                <Td><KycBadge status={a.status} /></Td>
                <Td className="text-xs text-slate-500">{fmtDate(a.sentToPoliceAt, true)}</Td>
                <Td className="text-xs text-slate-500">{fmtDate(a.policeAt, true)}</Td>
              </tr>
            ))}
          </Table>
        </div>
      </Card>
    </div>
  );
}
