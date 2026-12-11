'use client';
import { createBatch } from '../actions';
import { ActionForm } from '@/components/forms/action-form';
import { Field, Input, SubmitButton } from '@/components/ui';

export function CreateBatchForm() {
  return (
    <ActionForm action={createBatch} className="grid gap-4 sm:grid-cols-[1fr_200px_auto] sm:items-end">
      <Field label="New batch name"><Input name="name" required minLength={2} maxLength={120} placeholder="e.g. Head office — December 2026" /></Field>
      <Field label="Target date (optional)"><Input name="targetDate" type="date" /></Field>
      <SubmitButton>Create batch</SubmitButton>
    </ActionForm>
  );
}
