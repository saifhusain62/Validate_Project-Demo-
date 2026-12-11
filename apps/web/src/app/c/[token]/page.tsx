import { ShieldCheck } from 'lucide-react';
import { api, ApiError } from '@/lib/server/api';
import { ConsentFlow } from './consent-flow';
import type { ConsentView } from './types';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Validate — consent', robots: { index: false }, referrer: 'no-referrer' };

/** Employee page, opened from the SMS link. Works on a low-end phone: no heavy assets, plain forms. */
export default async function ConsentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let view: ConsentView | null = null, error: string | null = null;
  try { view = await api<ConsentView>(`/v1/consent/${encodeURIComponent(token)}`, { public: true }); }
  catch (e) { error = e instanceof ApiError && e.status === 410 ? 'expired' : 'invalid'; }
  return (
    <main className="min-h-screen bg-slate-100">
      <header className="flex items-center gap-2 bg-navy-900 px-4 py-3 text-white"><ShieldCheck className="h-6 w-6 fill-brand-500" /><span className="font-bold">Validate</span></header>
      <div className="mx-auto max-w-lg p-4">
        {error === 'expired' && <Msg bn="এই লিংকের মেয়াদ শেষ। নতুন লিংকের জন্য আপনার HR বিভাগে যোগাযোগ করুন।" en="This link has expired. Please ask your HR team for a new one." />}
        {error === 'invalid' && <Msg bn="লিংকটি সঠিক নয়।" en="This link is not valid." />}
        {view && <ConsentFlow token={token} initial={view} />}
      </div>
    </main>
  );
}

function Msg({ bn, en }: { bn: string; en: string }) {
  return <div className="rounded-xl bg-white p-5 shadow"><p className="font-semibold">{bn}</p><p className="mt-1 text-sm text-slate-600">{en}</p></div>;
}
