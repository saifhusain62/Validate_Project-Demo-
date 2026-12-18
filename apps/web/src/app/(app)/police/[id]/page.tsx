import Link from 'next/link';
import { ActionForm } from '@/components/forms/action-form';
import { Card, CardHeader, Field, PageHeader, Select, SubmitButton, Textarea } from '@/components/ui';
import { api } from '@/lib/server/api';
import { fmtDate } from '@/lib/format';
import { policeDecide } from '../../kyc/actions';
import { ExtractedExtra, KycBadge, MatchTable, NidImages, type KycDetail } from '../../kyc/shared';

export const dynamic = 'force-dynamic';

export default async function PoliceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = await api<KycDetail & { bank: string | null }>(`/v1/police/applications/${id}`);
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title={d.fullName} subtitle={<><Link href="/police" className="text-brand-600 hover:underline">Police verification</Link> · from {d.bank ?? 'bank'} · sent {fmtDate(d.sentToPoliceAt, true)}</>}
        actions={<KycBadge status={d.status} />} />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader title="Customer details" />
          <dl className="space-y-3 p-5 text-sm">
            {([['Name', d.fullName], ['NID number', d.nid], ['Phone', d.phone], ['Address', d.address], ['Bank', d.bank ?? '—']] as const).map(([k, v]) => (
              <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-medium">{v}</dd></div>
            ))}
          </dl>
          <div className="border-t border-slate-100 p-5">
            {d.status === 'sent_to_police' ? (
              <ActionForm action={policeDecide.bind(null, d.id)} className="space-y-3">
                <Field label="Decision"><Select name="decision" required defaultValue="verified"><option value="verified">Verified — no police record / identity confirmed</option><option value="rejected">Rejected</option></Select></Field>
                <Field label="Note"><Textarea name="note" required placeholder="What you checked, reference number…" /></Field>
                <SubmitButton className="w-full">Save decision</SubmitButton>
              </ActionForm>
            ) : (
              <p className="text-sm"><b>{d.status === 'police_verified' ? 'Verified' : 'Rejected'}</b> on {fmtDate(d.policeAt, true)}.<br /><span className="text-slate-600">{d.policeNote}</span></p>
            )}
          </div>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="NID card (preview)" />
          <NidImages d={d} />
        </Card>
      </div>

      <Card>
        <CardHeader title="Automatic NID check (by the system)" action={<span className="text-xs text-slate-500">{d.aiReason}</span>} />
        <div className="mt-3"><MatchTable d={d} /></div>
        <ExtractedExtra d={d} />
      </Card>
    </div>
  );
}
