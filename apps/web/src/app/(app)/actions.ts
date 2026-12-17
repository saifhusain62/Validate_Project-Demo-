'use server';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { act, api, apiJson, type ActionResult } from '@/lib/server/api';

export async function setLanguage(lang: 'en' | 'bn') {
  (await cookies()).set('lang', lang === 'bn' ? 'bn' : 'en', { httpOnly: false, sameSite: 'lax', path: '/', maxAge: 31536000 });
}

const str = (f: FormData, k: string) => { const v = f.get(k); return typeof v === 'string' ? v.trim() : ''; };
const num = (f: FormData, k: string) => (str(f, k) === '' ? undefined : Number(str(f, k)));

// ------------------------------------------------------------ batches (HR)
export async function createBatch(_: unknown, f: FormData): Promise<ActionResult> {
  let id = '';
  const r = await act(async () => { id = (await apiJson<{ id: string }>('/v1/batches', 'POST', { name: str(f, 'name'), targetDate: str(f, 'targetDate') || undefined })).id; });
  if (r.ok) redirect(`/batches/${id}`);
  return r;
}
export async function uploadBatchFile(batchId: string, _: unknown, f: FormData): Promise<ActionResult> {
  const fd = new FormData(); const file = f.get('file');
  if (!(file instanceof File) || !file.size) return { ok: false, error: 'Choose a CSV or XLSX file' };
  fd.set('file', file, file.name);
  const r = await act(() => api(`/v1/batches/${batchId}/upload`, { method: 'POST', body: fd }), 'File validated.');
  revalidatePath(`/batches/${batchId}`); return r;
}
export async function uploadBatchZip(batchId: string, _: unknown, f: FormData): Promise<ActionResult<{ attached: number; unmatched: string[]; rejected: string[] }>> {
  const fd = new FormData(); const file = f.get('file');
  if (!(file instanceof File) || !file.size) return { ok: false, error: 'Choose a ZIP file' };
  fd.set('file', file, file.name);
  const r = await act(() => api<{ attached: number; unmatched: string[]; rejected: string[] }>(`/v1/batches/${batchId}/documents`, { method: 'POST', body: fd }));
  if (r.ok && r.data) r.message = `${r.data.attached} scans attached${r.data.unmatched.length ? `, ${r.data.unmatched.length} not matched to an employee ID` : ''}${r.data.rejected.length ? `, ${r.data.rejected.length} rejected (type/size)` : ''}.`;
  revalidatePath(`/batches/${batchId}`); return r;
}
export async function submitBatch(batchId: string, _: unknown, fd?: FormData): Promise<ActionResult<{ cases: number; consentLinksSent: number; checksStarted?: number }>> {
  const consentOnFile = fd?.get('consentOnFile') === 'on';
  const r = await act(() => apiJson<{ cases: number; consentLinksSent: number; checksStarted?: number }>(`/v1/batches/${batchId}/submit`, 'POST', { consentOnFile }));
  if (r.ok && r.data) r.message = consentOnFile
    ? `Submitted: ${r.data.cases} cases opened. Fraud check started for ${r.data.checksStarted ?? 0} scanned certificate(s)${r.data.consentLinksSent ? `; ${r.data.consentLinksSent} employee(s) without a scan get an upload link` : ''}.`
    : `Submitted: ${r.data.cases} cases opened, ${r.data.consentLinksSent} consent links queued for SMS.`;
  revalidatePath(`/batches/${batchId}`); return r;
}
export async function reportLink(caseId: string): Promise<ActionResult<{ url: string }>> {
  return act(() => api<{ url: string }>(`/v1/cases/${caseId}/report.pdf`));
}
export async function invoiceLink(id: string): Promise<ActionResult<{ url: string }>> {
  return act(() => api<{ url: string }>(`/v1/invoices/${id}/pdf`));
}

// ------------------------------------------------------------ users
export async function inviteUser(_: unknown, f: FormData): Promise<ActionResult<{ email: string; tempPassword: string }>> {
  const orgId = str(f, 'orgId');
  const body = { email: str(f, 'email'), name: str(f, 'name'), role: str(f, 'role') };
  const path = orgId ? `/v1/admin/organizations/${orgId}/users` : str(f, 'staff') ? '/v1/admin/staff' : '/v1/users';
  const r = await act(() => apiJson<{ email: string; tempPassword: string }>(path, 'POST', body));
  revalidatePath('/organization'); return r;
}
export async function deactivateUser(userId: string, admin: boolean): Promise<ActionResult> {
  const r = await act(() => apiJson(admin ? `/v1/admin/users/${userId}/deactivate` : `/v1/users/${userId}/deactivate`, 'PATCH'), 'User deactivated.');
  revalidatePath('/organization'); return r;
}

// ------------------------------------------------------------ admin
export async function createOrganization(_: unknown, f: FormData): Promise<ActionResult<{ firstAdmin: { email: string; tempPassword: string } }>> {
  const r = await act(() => apiJson<{ firstAdmin: { email: string; tempPassword: string } }>('/v1/admin/organizations', 'POST', {
    name: str(f, 'name'), type: str(f, 'type'), pricePerCheckBdt: num(f, 'price'), adminEmail: str(f, 'adminEmail'), adminName: str(f, 'adminName'),
  }));
  revalidatePath('/organization'); return r;
}
export async function updateOrganization(id: string, _: unknown, f: FormData): Promise<ActionResult> {
  const r = await act(() => apiJson(`/v1/admin/organizations/${id}`, 'PATCH', { pricePerCheckBdt: num(f, 'price'), status: str(f, 'status') || undefined }), 'Saved.');
  revalidatePath('/organization'); return r;
}
export async function saveSettings(_: unknown, f: FormData): Promise<ActionResult> {
  const sla: Record<string, number> = {};
  for (const k of ['AWAITING_CONSENT', 'IN_REVIEW', 'ISSUER_PENDING', 'OUTCOME_PROPOSED']) { const v = num(f, `sla_${k}`); if (v) sla[k] = v; }
  const r = await act(() => apiJson('/v1/admin/settings', 'PUT', {
    aiReviewThreshold: num(f, 'aiReviewThreshold'), nameMatchThreshold: num(f, 'nameMatchThreshold'), vatPercent: num(f, 'vatPercent'),
    documentRetentionMonths: num(f, 'documentRetentionMonths'), slaHours: sla,
  }), 'Settings saved. They apply immediately — no deploy needed.');
  revalidatePath('/settings'); return r;
}
export async function saveIssuer(id: string | null, _: unknown, f: FormData): Promise<ActionResult> {
  const body = {
    nameEn: str(f, 'nameEn'), nameBn: str(f, 'nameBn') || undefined, type: str(f, 'type'), channel: str(f, 'channel'),
    contact: str(f, 'contact') || undefined, feeBdt: num(f, 'feeBdt') ?? 0, avgResponseDays: num(f, 'avgResponseDays') ?? 14,
    aliases: str(f, 'aliases').split(',').map((a) => a.trim()).filter(Boolean), active: str(f, 'active') !== 'false',
  };
  const r = await act(() => apiJson(id ? `/v1/admin/issuers/${id}` : '/v1/admin/issuers', id ? 'PATCH' : 'POST', body), 'Issuer saved.');
  revalidatePath('/settings'); return r;
}
export async function addFraudPattern(_: unknown, f: FormData): Promise<ActionResult> {
  const r = await act(() => apiJson('/v1/admin/fraud-patterns', 'POST', { type: str(f, 'type'), data: { value: str(f, 'value'), ...(str(f, 'type') === 'template_hash' ? { sha256: str(f, 'value') } : {}), note: str(f, 'note') } }), 'Pattern added.');
  revalidatePath('/settings'); return r;
}
export async function generateInvoices(_: unknown, f: FormData): Promise<ActionResult<unknown[]>> {
  const r = await act(() => apiJson<unknown[]>('/v1/admin/invoices/generate', 'POST', { period: str(f, 'period') }));
  if (r.ok) r.message = `${(r.data ?? []).length} invoice(s) for ${str(f, 'period')}.`;
  revalidatePath('/billing'); return r;
}
export async function markInvoicePaid(id: string, _: unknown, f: FormData): Promise<ActionResult> {
  const r = await act(() => apiJson(`/v1/admin/invoices/${id}/paid`, 'PATCH', { reference: str(f, 'reference') }), 'Marked as paid.');
  revalidatePath('/billing'); return r;
}

// ------------------------------------------------------------ analyst ops
const opsPath = (id: string) => `/cases/${id}`;
export async function opsAiCheck(id: string): Promise<ActionResult> {
  const r = await act(() => apiJson(`/v1/ops/cases/${id}/ai-check`, 'POST'), 'AI check completed.');
  revalidatePath(opsPath(id)); revalidatePath('/cases'); return r;
}
export async function opsClear(id: string, _: unknown, f: FormData): Promise<ActionResult> {
  const r = await act(() => apiJson(`/v1/ops/cases/${id}/clear`, 'POST', { note: str(f, 'note') }), 'Cleared — case moved to issuer verification.');
  revalidatePath(opsPath(id)); return r;
}
export async function opsReupload(id: string, _: unknown, f: FormData): Promise<ActionResult> {
  const r = await act(() => apiJson(`/v1/ops/cases/${id}/reupload-request`, 'POST', { note: str(f, 'note') }), 'Re-upload link sent to the employee.');
  revalidatePath(opsPath(id)); return r;
}
export async function opsCreateRequest(id: string, _: unknown, f: FormData): Promise<ActionResult> {
  const r = await act(() => apiJson(`/v1/ops/cases/${id}/issuer-requests`, 'POST', { issuerId: str(f, 'issuerId') || undefined, channel: str(f, 'channel') || undefined }), 'Issuer request created.');
  revalidatePath(opsPath(id)); return r;
}
export async function opsUpdateRequest(caseId: string, reqId: string, _: unknown, f: FormData): Promise<ActionResult> {
  const r = await act(() => apiJson(`/v1/ops/issuer-requests/${reqId}`, 'PATCH', {
    action: str(f, 'action'), result: str(f, 'result') || undefined, issuerReference: str(f, 'issuerReference') || undefined,
    note: str(f, 'note') || undefined, feePaidBdt: num(f, 'feePaidBdt'), paymentRef: str(f, 'paymentRef') || undefined,
  }), 'Issuer request updated.');
  revalidatePath(opsPath(caseId)); return r;
}
export async function opsEvidence(id: string, _: unknown, f: FormData): Promise<ActionResult> {
  const fd = new FormData();
  fd.set('type', str(f, 'type')); if (str(f, 'note')) fd.set('note', str(f, 'note'));
  const file = f.get('file'); if (file instanceof File && file.size) fd.set('file', file, file.name);
  const r = await act(() => api(`/v1/ops/cases/${id}/evidence`, { method: 'POST', body: fd }), 'Evidence added.');
  revalidatePath(opsPath(id)); return r;
}
export async function opsPropose(id: string, _: unknown, f: FormData): Promise<ActionResult> {
  const r = await act(() => apiJson(`/v1/ops/cases/${id}/proposal`, 'POST', { outcome: str(f, 'outcome'), reason: str(f, 'reason'), note: str(f, 'note') }), 'Outcome proposed. A second analyst must approve it.');
  revalidatePath(opsPath(id)); return r;
}
export async function opsApprove(id: string, _: unknown, f: FormData): Promise<ActionResult> {
  const approve = str(f, 'decision') === 'approve';
  const r = await act(() => apiJson(`/v1/ops/cases/${id}/approval`, 'POST', { approve, note: str(f, 'note') || undefined }), approve ? 'Approved. The report is being generated.' : 'Proposal rejected; case returned to review.');
  revalidatePath(opsPath(id)); return r;
}
export async function opsBulkLetter(issuerId: string, caseIds: string[], _: unknown, f: FormData): Promise<ActionResult<{ reference: string; count: number; letter: string }>> {
  const r = await act(() => apiJson<{ reference: string; count: number; letter: string }>(`/v1/ops/issuer-queue/${issuerId}/bulk-letter`, 'POST', { caseIds, issuerReference: str(f, 'issuerReference') || undefined }));
  revalidatePath('/issuer-queue'); return r;
}
export async function verifyLookup(_: unknown, f: FormData): Promise<ActionResult<Record<string, unknown>>> {
  const raw = str(f, 'token');
  const token = raw.split('/verify/').pop()?.split(/[?#]/)[0] ?? '';
  return act(() => api<Record<string, unknown>>(`/v1/verify/${encodeURIComponent(token)}`, { public: true }));
}
