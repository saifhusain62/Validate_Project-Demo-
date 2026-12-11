'use client';
import { useState } from 'react';
import { REASON_CODES, PROPOSABLE_OUTCOMES } from '@validate/shared';
import { opsApprove, opsClear, opsCreateRequest, opsEvidence, opsPropose, opsReupload, opsUpdateRequest } from '../../actions';
import { ActionForm } from '@/components/forms/action-form';
import { Card, Field, Input, Select, StatusBadge, SubmitButton, Textarea } from '@/components/ui';
import { fmtDate, human } from '@/lib/format';
import type { CaseDetail } from './page';

export function CaseActions({ c, issuers }: { c: CaseDetail; issuers: Array<{ id: string; nameEn: string }> }) {
  const [outcome, setOutcome] = useState<(typeof PROPOSABLE_OUTCOMES)[number]>('verified');
  const [flash, setFlash] = useState<{ ok: boolean; message?: string; error?: string } | null>(null);
  const onResult = (r: { ok: boolean; message?: string; error?: string }) => setFlash(r);
  return (
    <div className="space-y-6">
      {flash && <div role={flash.ok ? 'status' : 'alert'} className={`rounded-xl p-4 text-sm ${flash.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{flash.ok ? flash.message : flash.error}</div>}
      {c.state === 'IN_REVIEW' && (
        <Card className="p-5">
          <h2 className="mb-1 font-semibold">Review</h2>
          <p className="mb-3 text-sm text-slate-600">Look at the flags and the document. Clear it to continue to issuer verification, or ask the employee for a new scan.</p>
          <ActionForm action={opsClear.bind(null, c.id)} onResult={onResult}>
            <Field label="Why is it cleared?"><Textarea name="note" required minLength={5} placeholder="e.g. ELA hotspot is the scanner stamp; text consistent with template" /></Field>
            <SubmitButton className="mt-3">Clear → issuer verification</SubmitButton>
          </ActionForm>
          <ActionForm action={opsReupload.bind(null, c.id)} className="mt-5 border-t pt-4">
            <Field label="Ask for a new scan — reason"><Input name="note" required minLength={5} placeholder="e.g. photo too blurry to read the roll number" /></Field>
            <SubmitButton variant="outline" className="mt-3">Send re-upload link</SubmitButton>
          </ActionForm>
        </Card>
      )}

      {c.state === 'ISSUER_PENDING' && (
        <Card className="p-5">
          <h2 className="mb-3 font-semibold">Issuer verification</h2>
          <ActionForm action={opsCreateRequest.bind(null, c.id)} className="grid gap-3 sm:grid-cols-2">
            {!c.certificate.issuerId && (
              <Field label="Match issuer from directory"><Select name="issuerId" required><option value="">Choose…</option>{issuers.map((i) => <option key={i.id} value={i.id}>{i.nameEn}</option>)}</Select></Field>
            )}
            <Field label="Channel"><Select name="channel" defaultValue={c.certificate.issuer?.channel}><option value="">issuer default</option>{['eapostille', 'email', 'portal', 'letter', 'visit'].map((ch) => <option key={ch}>{ch}</option>)}</Select></Field>
            <div className="flex items-end"><SubmitButton variant="outline">New issuer request</SubmitButton></div>
          </ActionForm>
        </Card>
      )}

      {['ISSUER_PENDING', 'IN_REVIEW', 'OUTCOME_PROPOSED'].includes(c.state) && (
        <Card className="p-5">
          <h2 className="mb-3 font-semibold">Add evidence</h2>
          <ActionForm action={opsEvidence.bind(null, c.id)} className="space-y-3">
            <Field label="Type"><Select name="type"><option value="issuer_letter">Issuer letter</option><option value="issuer_email">Issuer email</option><option value="portal_screenshot">Portal screenshot</option><option value="eapostille_record">e-Apostille record</option><option value="note">Note</option></Select></Field>
            <Field label="Note"><Textarea name="note" placeholder="What does this show?" /></Field>
            <input type="file" name="file" accept=".pdf,.jpg,.jpeg,.png" className="block text-sm" />
            <SubmitButton variant="outline">Add evidence</SubmitButton>
          </ActionForm>
        </Card>
      )}

      {c.state === 'ISSUER_PENDING' && (
        <Card className="p-5">
          <h2 className="mb-1 font-semibold">Propose outcome</h2>
          <p className="mb-3 text-sm text-slate-600">A second analyst must approve it before the customer sees anything.</p>
          <ActionForm action={opsPropose.bind(null, c.id)} className="space-y-3" onResult={onResult}>
            <Field label="Outcome"><Select name="outcome" value={outcome} onChange={(e) => setOutcome(e.target.value as typeof outcome)}>{PROPOSABLE_OUTCOMES.map((o) => <option key={o} value={o}>{human(o)}</option>)}</Select></Field>
            <Field label="Reason code"><Select name="reason" key={outcome}>{Object.entries(REASON_CODES[outcome]).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <Field label="Note (required)"><Textarea name="note" required minLength={10} placeholder="Summarise the evidence for the second analyst" /></Field>
            <SubmitButton>Propose</SubmitButton>
          </ActionForm>
        </Card>
      )}

      {c.state === 'OUTCOME_PROPOSED' && (
        <Card className="p-5">
          <h2 className="mb-1 font-semibold">Second-analyst approval</h2>
          {c.isMine ? (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">You proposed this outcome. Four-eyes rule: a different analyst must approve or reject it.</p>
          ) : (
            <ActionForm action={opsApprove.bind(null, c.id)} className="space-y-3" onResult={onResult}>
              <Field label="Comment"><Textarea name="note" placeholder="Optional for approval; required in practice when rejecting" /></Field>
              <div className="flex gap-2">
                <SubmitButton name="decision" value="approve">Approve</SubmitButton>
                <SubmitButton name="decision" value="reject" variant="outline">Reject → back to review</SubmitButton>
              </div>
            </ActionForm>
          )}
        </Card>
      )}
    </div>
  );
}

export function RequestRow({ caseId, r }: { caseId: string; r: CaseDetail['issuerRequests'][number] }) {
  const [open, setOpen] = useState(false);
  const late = r.nextFollowUpAt && new Date(r.nextFollowUpAt).getTime() < Date.now() && r.status !== 'responded';
  return (
    <div className={`p-5 text-sm ${r.status === 'overdue' || late ? 'bg-red-50/60' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><p className="font-medium">{r.issuer.nameEn} <span className="text-xs text-slate-500">via {r.channel}</span></p>
          <p className="text-xs text-slate-500">sent {fmtDate(r.sentAt, true)} · follow-ups {r.followUpCount} · next {fmtDate(r.nextFollowUpAt)}{r.issuerReference && ` · ref ${r.issuerReference}`}{r.feePaidBdt ? ` · fee ৳${r.feePaidBdt}` : ''}</p></div>
        <div className="flex items-center gap-2"><StatusBadge value={r.status} />{r.result && <StatusBadge value={r.result} />}
          <a className="text-xs text-brand-600" href={`/issuer-queue/letter/${r.id}`} target="_blank">Letter</a>
          {r.status !== 'responded' && r.status !== 'closed' && <button className="text-xs text-brand-600" onClick={() => setOpen(!open)}>{open ? 'Close' : 'Update'}</button>}</div>
      </div>
      {open && (
        <ActionForm action={opsUpdateRequest.bind(null, caseId, r.id)} className="mt-3 grid gap-3 sm:grid-cols-3">
          <Field label="Action"><Select name="action" defaultValue={r.status === 'draft' ? 'sent' : 'response'}><option value="sent">Mark sent</option><option value="follow_up">Followed up</option><option value="response">Issuer replied</option><option value="close">Close</option></Select></Field>
          <Field label="Issuer result (if replied)"><Select name="result"><option value="">—</option><option value="confirmed">Confirmed — details match</option><option value="not_found">No record</option><option value="mismatch">Details differ</option></Select></Field>
          <Field label="Issuer reference"><Input name="issuerReference" defaultValue={r.issuerReference ?? ''} /></Field>
          <Field label="Fee paid (BDT)"><Input name="feePaidBdt" type="number" min={0} defaultValue={r.feePaidBdt || r.issuer.feeBdt} /></Field>
          <Field label="Payment ref."><Input name="paymentRef" defaultValue={r.paymentRef ?? ''} /></Field>
          <Field label="Note"><Input name="note" /></Field>
          <div className="sm:col-span-3"><SubmitButton>Save</SubmitButton></div>
        </ActionForm>
      )}
    </div>
  );
}
