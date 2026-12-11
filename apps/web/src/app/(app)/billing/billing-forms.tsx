'use client';
import { generateInvoices, markInvoicePaid } from '../actions';
import { ActionForm } from '@/components/forms/action-form';
import { Field, Input, SubmitButton } from '@/components/ui';

export function GenerateForm() {
  const now = new Date();
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return (
    <ActionForm action={generateInvoices} className="flex flex-wrap items-end gap-3">
      <Field label="Billing period"><Input name="period" type="month" defaultValue={prev.toISOString().slice(0, 7)} required /></Field>
      <SubmitButton>Generate invoices</SubmitButton>
    </ActionForm>
  );
}

export function PaidForm({ id }: { id: string }) {
  return (
    <ActionForm action={markInvoicePaid.bind(null, id)} className="flex items-center gap-2" resetOnSuccess={false}>
      <Input name="reference" placeholder="Bank transfer ref." required minLength={2} className="w-40" />
      <SubmitButton variant="outline">Mark paid</SubmitButton>
    </ActionForm>
  );
}
