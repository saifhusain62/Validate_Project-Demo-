'use client';
import { opsBulkLetter } from '../actions';
import { ActionForm } from '@/components/forms/action-form';
import { Input, SubmitButton } from '@/components/ui';

export function BulkLetter({ issuerId, caseIds }: { issuerId: string; caseIds: string[] }) {
  return (
    <ActionForm<{ reference: string; count: number; letter: string }> action={opsBulkLetter.bind(null, issuerId, caseIds)} className="flex flex-wrap items-center gap-2"
      after={(r) => r.ok && r.data ? (
        <div className="w-full">
          <p className="text-sm text-emerald-700">{r.data.count} requests marked sent (ref {r.data.reference}). Copy the letter:</p>
          <textarea readOnly className="mt-2 h-64 w-full rounded-lg border p-2 font-mono text-xs" value={r.data.letter} />
        </div>
      ) : null}>
      <Input name="issuerReference" placeholder="Your letter ref. (optional)" className="w-48" />
      <SubmitButton>Generate letter & mark sent</SubmitButton>
    </ActionForm>
  );
}
