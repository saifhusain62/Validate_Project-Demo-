'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { act, api, apiJson, type ActionResult } from '@/lib/server/api';

const str = (f: FormData, k: string) => { const v = f.get(k); return typeof v === 'string' ? v.trim() : ''; };

export async function createKyc(_: unknown, f: FormData): Promise<ActionResult> {
  let id = '';
  const r = await act(async () => {
    id = (await apiJson<{ id: string }>('/v1/kyc', 'POST', { fullName: str(f, 'fullName'), nid: str(f, 'nid'), phone: str(f, 'phone'), address: str(f, 'address') })).id;
  });
  if (r.ok) redirect(`/kyc/${id}`);
  return r;
}

/** Upload the NID (two pictures, one picture with both sides, or a PDF) and start the automatic check. */
export async function uploadNidAndCheck(id: string, _: unknown, f: FormData): Promise<ActionResult> {
  const files = f.getAll('files').filter((x): x is File => x instanceof File && x.size > 0);
  const r = await act(async () => {
    if (!files.length) throw new Error('Choose the NID: two pictures (front and back), or one PDF');
    if (files.length > 2) throw new Error('Choose at most two files: the front and the back');
    const fd = new FormData();
    for (const file of files) fd.append('files', file, file.name);
    await api(`/v1/kyc/${id}/nid-files`, { method: 'POST', body: fd });
    await apiJson(`/v1/kyc/${id}/check`, 'POST', {});
  }, 'NID uploaded — the system is reading the card and matching the details (about 30–60 seconds).');
  revalidatePath(`/kyc/${id}`);
  return r;
}

export async function confirmManually(id: string, _: unknown, f: FormData): Promise<ActionResult> {
  const r = await act(() => apiJson(`/v1/kyc/${id}/confirm`, 'POST', { note: str(f, 'note') }), 'Confirmed — you can now send it to police verification.');
  revalidatePath(`/kyc/${id}`);
  return r;
}

export async function sendToPolice(id: string, _: unknown): Promise<ActionResult> {
  const r = await act(() => apiJson(`/v1/kyc/${id}/send-to-police`, 'POST', {}), 'Sent to police verification.');
  revalidatePath(`/kyc/${id}`);
  return r;
}

export async function policeDecide(id: string, _: unknown, f: FormData): Promise<ActionResult> {
  const r = await act(() => apiJson(`/v1/police/applications/${id}/decision`, 'POST', { decision: str(f, 'decision'), note: str(f, 'note') }), 'Decision saved.');
  revalidatePath(`/police/${id}`);
  return r;
}

export async function deleteKyc(id: string): Promise<ActionResult> {
  const r = await act(() => apiJson(`/v1/kyc/${id}`, 'DELETE', {}), 'Application deleted.');
  revalidatePath('/kyc');
  return r;
}
