'use client';
import { addFraudPattern, saveIssuer, saveSettings } from '../actions';
import { ActionForm } from '@/components/forms/action-form';
import { Field, Input, Select, SubmitButton } from '@/components/ui';

export interface SettingsT { aiReviewThreshold: number; nameMatchThreshold: number; vatPercent: number; documentRetentionMonths: number; slaHours: Record<string, number> }

export function SettingsForm({ s }: { s: SettingsT }) {
  return (
    <ActionForm action={saveSettings} className="grid gap-4 sm:grid-cols-4" resetOnSuccess={false}>
      <Field label="AI review threshold (0–100)" hint="Score at or above → analyst review"><Input name="aiReviewThreshold" type="number" min={1} max={100} defaultValue={s.aiReviewThreshold} /></Field>
      <Field label="Name match threshold" hint="0.85 = 85% similarity"><Input name="nameMatchThreshold" type="number" step="0.01" min={0.5} max={1} defaultValue={s.nameMatchThreshold} /></Field>
      <Field label="VAT %"><Input name="vatPercent" type="number" step="0.5" min={0} max={50} defaultValue={s.vatPercent} /></Field>
      <Field label="Document retention (months)"><Input name="documentRetentionMonths" type="number" min={1} max={120} defaultValue={s.documentRetentionMonths} /></Field>
      {(['AWAITING_CONSENT', 'IN_REVIEW', 'ISSUER_PENDING', 'OUTCOME_PROPOSED'] as const).map((k) => (
        <Field key={k} label={`SLA hours — ${k.replace(/_/g, ' ').toLowerCase()}`} hint={k === 'ISSUER_PENDING' ? 'used when the issuer has no average set' : undefined}>
          <Input name={`sla_${k}`} type="number" min={1} defaultValue={s.slaHours[k]} />
        </Field>
      ))}
      <div className="sm:col-span-4"><SubmitButton>Save settings</SubmitButton></div>
    </ActionForm>
  );
}

export interface IssuerT { id: string; nameEn: string; nameBn: string | null; aliases: string[]; type: string; channel: string; contact: string | null; feeBdt: number; avgResponseDays: number; active: boolean }
const TYPES = ['education_board', 'public_university', 'private_university', 'professional_body', 'foreign', 'other'];
const CHANNELS = ['eapostille', 'email', 'portal', 'letter', 'visit'];

export function IssuerForm({ issuer }: { issuer?: IssuerT }) {
  return (
    <ActionForm action={saveIssuer.bind(null, issuer?.id ?? null)} className="grid gap-3 sm:grid-cols-4" resetOnSuccess={!issuer}>
      <Field label="Name (English)"><Input name="nameEn" required defaultValue={issuer?.nameEn} /></Field>
      <Field label="Name (Bangla)"><Input name="nameBn" defaultValue={issuer?.nameBn ?? ''} /></Field>
      <Field label="Type"><Select name="type" defaultValue={issuer?.type ?? 'private_university'}>{TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}</Select></Field>
      <Field label="Channel"><Select name="channel" defaultValue={issuer?.channel ?? 'email'}>{CHANNELS.map((t) => <option key={t}>{t}</option>)}</Select></Field>
      <Field label="Aliases (comma-separated)"><Input name="aliases" defaultValue={issuer?.aliases.join(', ')} /></Field>
      <Field label="Contact"><Input name="contact" defaultValue={issuer?.contact ?? ''} /></Field>
      <Field label="Fee (BDT)"><Input name="feeBdt" type="number" min={0} defaultValue={issuer?.feeBdt ?? 0} /></Field>
      <Field label="Avg response (days)"><Input name="avgResponseDays" type="number" min={1} defaultValue={issuer?.avgResponseDays ?? 14} /></Field>
      {issuer && <Field label="Active"><Select name="active" defaultValue={String(issuer.active)}><option value="true">yes</option><option value="false">no</option></Select></Field>}
      <div className="flex items-end"><SubmitButton variant={issuer ? 'outline' : 'solid'}>{issuer ? 'Save' : 'Add issuer'}</SubmitButton></div>
    </ActionForm>
  );
}

export function FraudForm() {
  return (
    <ActionForm action={addFraudPattern} className="grid gap-3 sm:grid-cols-[180px_1fr_1fr_auto] sm:items-end">
      <Field label="Type"><Select name="type"><option value="template_hash">Forged template (SHA-256)</option><option value="fake_institution">Fake institution</option><option value="repeat_subject">Repeat subject</option></Select></Field>
      <Field label="Value"><Input name="value" required placeholder="hash or institution name" /></Field>
      <Field label="Note"><Input name="note" /></Field>
      <SubmitButton>Add pattern</SubmitButton>
    </ActionForm>
  );
}
