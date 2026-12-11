'use server';
import { api, apiJson, act, type ActionResult } from '@/lib/server/api';
import type { ConsentView } from './types';

const base = (t: string) => `/v1/consent/${encodeURIComponent(t)}`;

export async function decide(token: string, decision: 'give' | 'refuse', version: string, language: 'bn' | 'en'): Promise<ActionResult<ConsentView>> {
  return act(() => apiJson<ConsentView>(base(token), 'POST', { decision, version, language }, { public: true }));
}
export async function confirmDetails(token: string, data: Record<string, string>): Promise<ActionResult<ConsentView>> {
  const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== ''));
  return act(() => apiJson<ConsentView>(`${base(token)}/confirm`, 'POST', clean, { public: true }));
}
export async function uploadDocument(token: string, f: FormData): Promise<ActionResult<ConsentView>> {
  const file = f.get('file');
  if (!(file instanceof File) || !file.size) return { ok: false, error: 'Choose a file / ফাইল নির্বাচন করুন' };
  const fd = new FormData(); fd.set('file', file, file.name || 'certificate.jpg');
  return act(() => api<ConsentView>(`${base(token)}/documents`, { method: 'POST', body: fd, public: true }));
}
export async function withdraw(token: string): Promise<ActionResult<ConsentView>> {
  return act(() => apiJson<ConsentView>(`${base(token)}/withdraw`, 'POST', undefined, { public: true }));
}
