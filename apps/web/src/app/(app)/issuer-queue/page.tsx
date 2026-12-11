import { api } from '@/lib/server/api';
import { Badge, Card, PageHeader, Table, Td } from '@/components/ui';
import { BulkLetter } from './bulk-letter';

interface Group { issuerId: string | null; name: string; channel: string | null; feeBdt: number; avgResponseDays: number | null; caseIds: string[] }

export default async function IssuerQueuePage() {
  const q = await api<{ groups: Group[]; overdueRequests: number }>('/v1/ops/issuer-queue');
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Issuer requests — bulk mode" subtitle="Cases waiting for an issuer, grouped so one letter can list many graduates. Overdue requests are flagged in red on each case."
        actions={q.overdueRequests > 0 && <Badge tone="red">{q.overdueRequests} overdue request(s)</Badge>} />
      <Card>
        <Table head={['Issuer', 'Channel', 'Cases', 'Fee each', 'Avg. response', '']} empty="No cases are waiting for an issuer letter.">
          {q.groups.map((g) => (
            <tr key={g.issuerId ?? g.name} className="align-top">
              <Td className="font-medium">{g.name}</Td><Td>{g.channel ?? '—'}</Td><Td className="tabular-nums">{g.caseIds.length}</Td><Td>৳{g.feeBdt}</Td><Td>{g.avgResponseDays ? `${g.avgResponseDays} d` : '—'}</Td>
              <Td>{g.issuerId ? <BulkLetter issuerId={g.issuerId} caseIds={g.caseIds} /> : <span className="text-xs text-amber-700">Match the issuer on each case first</span>}</Td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
