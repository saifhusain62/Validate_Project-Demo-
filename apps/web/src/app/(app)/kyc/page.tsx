import Link from 'next/link';
import { ActionForm } from '@/components/forms/action-form';
import { Card, CardHeader, Field, Input, PageHeader, Stat, SubmitButton, Table, Td, Textarea } from '@/components/ui';
import { api } from '@/lib/server/api';
import { fmtDate } from '@/lib/format';
import { createKyc } from './actions';
import { KycBadge, type KycSummary } from './shared';
import { AutoRefresh } from './auto-refresh';
import { DeleteKycButton } from './delete-button';

const LOCKED = ['checking', 'sent_to_police', 'police_verified', 'police_rejected'];

export const dynamic = 'force-dynamic';

const FILTERS = [['', 'All'], ['fraud', 'Fraud'], ['passed', 'Passed'], ['checking', 'Checking'], ['unreadable', 'Unreadable'], ['sent_to_police', 'With police'], ['police_verified', 'Police verified'], ['police_rejected', 'Police rejected']] as const;

export default async function KycPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status = '' } = await searchParams;
  const data = await api<{ items: KycSummary[]; counts: Record<string, number> }>(`/v1/kyc${status ? `?status=${status}` : ''}`);
  const c = data.counts; const total = Object.values(c).reduce((a, b) => a + b, 0);
  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader title="New customers" subtitle="Enter the customer's details, upload both sides of the NID card, and the system matches name, NID number and address automatically." />
      {(c.checking ?? 0) > 0 && <AutoRefresh />}
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Applications" value={total} />
        <Stat label="Passed" value={(c.passed ?? 0) + (c.sent_to_police ?? 0) + (c.police_verified ?? 0) + (c.police_rejected ?? 0)} tone="green" />
        <Stat label="Fraud" value={c.fraud ?? 0} tone="red" />
        <Stat label="Checking now" value={c.checking ?? 0} tone="blue" />
        <Stat label="With police" value={c.sent_to_police ?? 0} tone="amber" />
        <Stat label="Police verified" value={c.police_verified ?? 0} tone="green" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader title="New customer application" />
          <ActionForm action={createKyc} className="space-y-3 p-5">
            <Field label="Full name (as on NID)"><Input name="fullName" required placeholder="e.g. Md. Rahim Uddin" /></Field>
            <Field label="NID number" hint="10, 13 or 17 digits"><Input name="nid" required inputMode="numeric" placeholder="e.g. 1990123456" /></Field>
            <Field label="Phone number"><Input name="phone" required inputMode="tel" placeholder="01XXXXXXXXX" /></Field>
            <Field label="Address (as on NID)"><Textarea name="address" required placeholder="House, road, area, post office, upazila, district" /></Field>
            <SubmitButton className="w-full">Save and continue to NID upload</SubmitButton>
          </ActionForm>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Applications" />
          <nav aria-label="Filter" className="flex flex-wrap gap-2 px-5 pt-3">
            {FILTERS.map(([key, label]) => (
              <Link key={key || 'all'} href={key ? `/kyc?status=${key}` : '/kyc'}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${status === key ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
                {label}{key ? ` (${c[key] ?? 0})` : ` (${total})`}
              </Link>
            ))}
          </nav>
          <div className="mt-3">
            <Table head={['Customer', 'NID', 'Result', 'Why', 'Created', '']} empty="No applications yet — fill in the form to start.">
              {data.items.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50">
                  <Td><Link href={`/kyc/${a.id}`} className="font-medium text-brand-600 hover:underline">{a.fullName}</Link></Td>
                  <Td className="font-mono text-xs">••••{a.nidLast4}</Td>
                  <Td><KycBadge status={a.status} /></Td>
                  <Td className="max-w-xs text-xs text-slate-600"><span className="line-clamp-2" title={a.aiReason ?? ''}>{a.aiReason ?? '—'}</span></Td>
                  <Td className="text-xs text-slate-500">{fmtDate(a.createdAt, true)}</Td>
                  <Td className="w-10 text-right">{LOCKED.includes(a.status)
                    ? <span className="text-xs text-slate-300" title={a.status === 'checking' ? 'Wait for the check to finish' : 'With the police — cannot be deleted'}>—</span>
                    : <DeleteKycButton id={a.id} name={a.fullName} />}</Td>
                </tr>
              ))}
            </Table>
          </div>
        </Card>
      </div>
    </div>
  );
}
