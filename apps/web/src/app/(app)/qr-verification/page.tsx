'use client';
import { verifyLookup } from '../actions';
import { ActionForm } from '@/components/forms/action-form';
import { Card, Field, Input, PageHeader, StatusBadge, SubmitButton } from '@/components/ui';
import { fmtDate } from '@/lib/format';

export default function QrPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="QR verification" subtitle="Paste the link from a report's QR code to check it. The public page shows only report ID, organisation, outcome and date." />
      <Card className="p-5">
        <ActionForm action={verifyLookup} resetOnSuccess={false} after={(r) => r.ok && r.data ? (
          <dl className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-4 text-sm">
            <dt className="text-slate-500">Status</dt><dd><StatusBadge value={String(r.data.status)} /></dd>
            <dt className="text-slate-500">Report</dt><dd className="font-mono text-xs">{String(r.data.reportId)} (v{String(r.data.version)})</dd>
            <dt className="text-slate-500">Organisation</dt><dd>{String(r.data.organization)}</dd>
            <dt className="text-slate-500">Outcome</dt><dd><StatusBadge value={String(r.data.outcome)} /></dd>
            <dt className="text-slate-500">Date</dt><dd>{fmtDate(String(r.data.date))}</dd>
          </dl>
        ) : null}>
          <Field label="Verification link or token"><Input name="token" required placeholder="http://localhost:3000/verify/…" /></Field>
          <SubmitButton className="mt-3">Check</SubmitButton>
        </ActionForm>
      </Card>
    </div>
  );
}
