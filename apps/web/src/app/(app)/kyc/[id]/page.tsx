import Link from 'next/link';
import { ActionForm } from '@/components/forms/action-form';
import { Card, CardHeader, Field, Input, PageHeader, SubmitButton } from '@/components/ui';
import { api } from '@/lib/server/api';
import { fmtDate } from '@/lib/format';
import { confirmManually, sendToPolice, uploadNidAndCheck } from '../actions';
import { ExtractedExtra, KycBadge, MatchTable, NidImages, type KycDetail } from '../shared';
import { AutoRefresh } from '../auto-refresh';

export const dynamic = 'force-dynamic';

export default async function KycDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const d = await api<KycDetail>(`/v1/kyc/${id}`);
  const canUpload = ['draft', 'unreadable', 'fraud', 'passed'].includes(d.status);
  const banner = {
    passed: 'bg-emerald-50 text-emerald-800 ring-emerald-200', fraud: 'bg-red-50 text-red-800 ring-red-200', unreadable: 'bg-amber-50 text-amber-800 ring-amber-200',
    checking: 'bg-brand-50 text-brand-700 ring-brand-100', police_verified: 'bg-emerald-50 text-emerald-800 ring-emerald-200', police_rejected: 'bg-red-50 text-red-800 ring-red-200',
    sent_to_police: 'bg-violet-50 text-violet-800 ring-violet-200',
  }[d.status];
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {d.status === 'checking' && <AutoRefresh />}
      <PageHeader title={d.fullName} subtitle={<><Link href="/kyc" className="text-brand-600 hover:underline">New customers</Link> · created {fmtDate(d.createdAt, true)}</>}
        actions={<KycBadge status={d.status} />} />

      {banner && (
        <div className={`rounded-xl p-4 text-sm ring-1 ring-inset ${banner}`}>
          {d.status === 'checking' && 'Reading the NID card and matching the details… this page updates by itself (about 30–60 seconds).'}
          {d.status === 'passed' && <><b>PASSED.</b> {d.aiReason} You can now send it to police verification.</>}
          {d.status === 'fraud' && <><b>FRAUD.</b> {d.aiReason}</>}
          {d.status === 'unreadable' && <><b>{d.matchResult ? 'Needs a manual check.' : 'Could not read the card.'}</b> {d.aiReason}</>}
          {d.status === 'sent_to_police' && <>Sent to police verification on {fmtDate(d.sentToPoliceAt, true)}. Waiting for the police.</>}
          {d.status === 'police_verified' && <><b>Police verified</b> on {fmtDate(d.policeAt, true)}. {d.policeNote}</>}
          {d.status === 'police_rejected' && <><b>Police rejected</b> on {fmtDate(d.policeAt, true)}. {d.policeNote}</>}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader title="Customer details" />
          <dl className="space-y-3 p-5 text-sm">
            {([['Name', d.fullName], ['NID number', d.nid], ['Phone', d.phone], ['Address', d.address]] as const).map(([k, v]) => (
              <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-medium">{v}</dd></div>
            ))}
          </dl>
          {d.status === 'unreadable' && d.matchResult && !Object.values(d.matchResult).some((f) => f.state === 'mismatch') && (
            <ActionForm action={confirmManually.bind(null, d.id)} className="space-y-3 border-t border-slate-100 p-5">
              <p className="text-sm text-slate-600">Open the NID images and compare them with the details yourself. If name, NID number and address are the same, confirm here. Your name and note are saved in the audit log.</p>
              <Field label="What you checked"><Input name="note" required minLength={5} placeholder="e.g. Checked the card: address matches word by word" /></Field>
              <SubmitButton className="w-full">I checked the card — details match</SubmitButton>
            </ActionForm>
          )}
          {d.status === 'passed' && (
            <div className="border-t border-slate-100 p-5">
              <ActionForm action={sendToPolice.bind(null, d.id)}>
                <SubmitButton className="w-full">Pass to police verification →</SubmitButton>
              </ActionForm>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="NID card" />
          <NidImages d={d} />
          {canUpload && (
            <ActionForm action={uploadNidAndCheck.bind(null, d.id)} className="border-t border-slate-100 p-5">
              <Field label={d.nidFrontUrl ? 'Replace the NID' : 'NID card'} hint="Two pictures (front and back, any order), one picture with both sides, or one PDF scan. Hold Ctrl/⌘ to pick two files.">
                <Input type="file" name="files" accept="image/jpeg,image/png,application/pdf" multiple required />
              </Field>
              <SubmitButton className="mt-4">{d.nidFrontUrl ? 'Upload & check again' : 'Upload & verify'}</SubmitButton>
            </ActionForm>
          )}
        </Card>
      </div>

      {(d.matchResult || d.extracted) && (
        <Card>
          <CardHeader title="Verification result" action={d.aiModel ? <span className="text-xs text-slate-500">read by {d.aiModel} · {fmtDate(d.checkedAt, true)}</span> : null} />
          <div className="mt-3"><MatchTable d={d} /></div>
          <ExtractedExtra d={d} />
        </Card>
      )}
    </div>
  );
}
