'use client';
import { useState } from 'react';
import { deactivateUser, inviteUser, createOrganization, updateOrganization } from '../actions';
import { ActionForm } from '@/components/forms/action-form';
import { Field, Input, Select, SubmitButton } from '@/components/ui';

function TempPassword({ email, pw }: { email: string; pw: string }) {
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
      <p className="font-semibold">Account created for {email}</p>
      <p className="mt-1">One-time temporary password (shown only now — share it securely, not by the same channel as the email):</p>
      <code className="mt-2 block select-all rounded bg-white px-2 py-1 font-mono">{pw}</code>
      <p className="mt-2 text-xs text-slate-600">At first sign-in they must set a new password (and set up an authenticator app when two-factor is enabled) before they can see any page.</p>
    </div>
  );
}

export function InviteForm({ roles, orgId, staff }: { roles: Array<[string, string]>; orgId?: string; staff?: boolean }) {
  return (
    <ActionForm action={inviteUser} className="grid gap-3 sm:grid-cols-[1fr_1fr_180px_auto] sm:items-end"
      after={(r) => (r.ok && r.data ? <TempPassword email={r.data.email} pw={r.data.tempPassword} /> : null)}>
      {orgId && <input type="hidden" name="orgId" value={orgId} />}
      {staff && <input type="hidden" name="staff" value="1" />}
      <Field label="Full name"><Input name="name" required minLength={2} /></Field>
      <Field label="Work email"><Input name="email" type="email" required /></Field>
      <Field label="Role"><Select name="role">{roles.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
      <SubmitButton>Invite</SubmitButton>
    </ActionForm>
  );
}

export function DeactivateButton({ userId, admin }: { userId: string; admin?: boolean }) {
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span>
      <button className="rounded-lg border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
        onClick={async () => { if (!confirm('Deactivate this user? They lose access immediately.')) return; const r = await deactivateUser(userId, !!admin); setMsg(r.ok ? null : r.error); }}>Deactivate</button>
      {msg && <span className="ml-2 text-xs text-red-600">{msg}</span>}
    </span>
  );
}

export function CreateOrgForm() {
  return (
    <ActionForm action={createOrganization} className="grid gap-3 sm:grid-cols-3"
      after={(r) => (r.ok && r.data ? <div className="sm:col-span-3"><TempPassword email={r.data.firstAdmin.email} pw={r.data.firstAdmin.tempPassword} /></div> : null)}>
      <Field label="Organisation name"><Input name="name" required /></Field>
      <Field label="Type"><Select name="type"><option value="bank">Bank</option><option value="nbfi">NBFI</option><option value="corporate">Corporate</option></Select></Field>
      <Field label="Price per check (BDT)"><Input name="price" type="number" min={0} defaultValue={350} required /></Field>
      <Field label="First org admin — name"><Input name="adminName" required /></Field>
      <Field label="First org admin — email"><Input name="adminEmail" type="email" required /></Field>
      <div className="flex items-end"><SubmitButton className="w-full">Create & invite admin</SubmitButton></div>
    </ActionForm>
  );
}

export function OrgPricingForm({ id, price, status }: { id: string; price: number; status: string }) {
  return (
    <ActionForm action={updateOrganization.bind(null, id)} className="flex flex-wrap items-center gap-2" resetOnSuccess={false}>
      <Input name="price" type="number" min={0} defaultValue={price} className="w-24" aria-label="Price per check (BDT)" />
      <Select name="status" defaultValue={status} className="w-32" aria-label="Status"><option value="active">active</option><option value="suspended">suspended</option><option value="closed">closed</option></Select>
      <SubmitButton variant="outline">Save</SubmitButton>
    </ActionForm>
  );
}
