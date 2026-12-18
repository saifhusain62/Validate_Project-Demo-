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

/** Upload the NID front/back (whichever were chosen) and start the automatic check. */
export async function uploadNidAndCheck(id: string, _: unknown, f: FormData): Promise<ActionResult> {
  const r = await act(async () => {
    for (const side of ['front', 'back'] as const) {
      const file = f.get(side);
      if (file instanceof File && file.size) {
        const fd = new FormData(); fd.set('file', file, file.name);
        await api(`/v1/kyc/${id}/nid?side=${side}`, { method: 'POST', body: fd });
      }
    }
    await apiJson(`/v1/kyc/${id}/check`, 'POST', {});
  }, 'NID uploaded — the system is reading the card and matching the details (about 1 minute).');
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
