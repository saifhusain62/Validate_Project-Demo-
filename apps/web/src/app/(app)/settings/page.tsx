import { api } from '@/lib/server/api';
import { Badge, Card, CardHeader, PageHeader, Stat, Table, Td } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { FraudForm, IssuerForm, SettingsForm, type IssuerT, type SettingsT } from './settings-forms';

interface Health { byState: Record<string, number>; oldestOpenCase: { id: string; state: string; createdAt: string } | null; overdueCases: number; issuerBacklog: Array<{ issuer: string; status: string; count: number }>; queues: Record<string, Record<string, number>> | null }

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ issuer?: string }> }) {
  const { issuer: editId } = await searchParams;
  const [settings, issuers, health, patterns] = await Promise.all([
    api<SettingsT>('/v1/admin/settings'), api<IssuerT[]>('/v1/admin/issuers'), api<Health>('/v1/admin/health'),
    api<Array<{ id: string; type: string; data: Record<string, string>; createdAt: string }>>('/v1/admin/fraud-patterns'),
  ]);
  const editing = issuers.find((i) => i.id === editId);
  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader title="Settings & system health" subtitle="Every change here is audited with before and after values." />

      <section className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Awaiting consent" value={health.byState.AWAITING_CONSENT ?? 0} />
        <Stat label="In review" value={health.byState.IN_REVIEW ?? 0} tone="amber" />
        <Stat label="Issuer pending" value={health.byState.ISSUER_PENDING ?? 0} tone="blue" />
        <Stat label="Proposed" value={health.byState.OUTCOME_PROPOSED ?? 0} />
        <Stat label="Past SLA" value={health.overdueCases} tone={health.overdueCases ? 'red' : 'slate'} />
        <Stat label="Oldest open case" value={health.oldestOpenCase ? fmtDate(health.oldestOpenCase.createdAt) : '—'} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Job queues" />
          <Table head={['Queue', 'Waiting', 'Active', 'Delayed', 'Failed']}>
            {Object.entries(health.queues ?? {}).map(([q, c]) => (
              <tr key={q}><Td className="font-mono text-xs">{q}</Td><Td>{c.waiting}</Td><Td>{c.active}</Td><Td>{c.delayed}</Td><Td>{c.failed ? <Badge tone="red">{c.failed}</Badge> : 0}</Td></tr>
            ))}
          </Table>
        </Card>
        <Card>
          <CardHeader title="Issuer backlog" />
          <Table head={['Issuer', 'Status', 'Requests']} empty="No open issuer requests.">
            {health.issuerBacklog.map((b, i) => <tr key={i}><Td>{b.issuer}</Td><Td>{b.status}</Td><Td>{b.count}</Td></tr>)}
          </Table>
        </Card>
      </div>

      <Card className="p-5"><h2 className="mb-4 font-semibold">AI threshold, SLA targets, VAT, retention</h2><SettingsForm s={settings} /></Card>

      <Card>
        <CardHeader title={`Issuer directory (${issuers.length})`} />
        <div className="p-5">{editing ? <><p className="mb-2 text-sm font-medium">Editing {editing.nameEn} — <a className="text-brand-600" href="/settings">cancel</a></p><IssuerForm issuer={editing} /></> : <IssuerForm />}</div>
        <div className="max-h-[480px] overflow-y-auto border-t">
          <Table head={['Issuer', 'Type', 'Channel', 'Fee', 'Avg. days', 'Aliases', '']}>
            {issuers.map((i) => (
              <tr key={i.id} className={i.active ? '' : 'opacity-50'}><Td className="font-medium">{i.nameEn}{i.nameBn && <p className="text-xs text-slate-500">{i.nameBn}</p>}</Td><Td className="text-xs">{i.type.replace(/_/g, ' ')}</Td><Td>{i.channel}</Td><Td>{i.feeBdt}</Td><Td>{i.avgResponseDays}</Td><Td className="text-xs text-slate-500">{i.aliases.join(', ')}</Td>
                <Td><a className="text-xs text-brand-600" href={`/settings?issuer=${i.id}`}>Edit</a></Td></tr>
            ))}
          </Table>
        </div>
      </Card>

      <Card>
        <CardHeader title="Fraud patterns" />
        <div className="p-5"><FraudForm /></div>
        <Table head={['Type', 'Value', 'Added']} empty="No patterns yet.">
          {patterns.map((p) => <tr key={p.id}><Td>{p.type.replace(/_/g, ' ')}</Td><Td className="font-mono text-xs">{p.data.value ?? p.data.sha256}</Td><Td>{fmtDate(p.createdAt)}</Td></tr>)}
        </Table>
      </Card>
    </div>
  );
}
