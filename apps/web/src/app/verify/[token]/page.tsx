import { CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/server/api';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Validate — report check', robots: { index: false } };

interface R { reportId: string; version: number; organization: string; outcome: string | null; outcomeLabel: { en: string; bn: string } | null; date: string; status: 'valid' | 'superseded'; sha256: string }

/** Public QR page: report ID, organisation, outcome and date only — never personal data. */
export default async function VerifyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await api<R>(`/v1/verify/${encodeURIComponent(token)}`, { public: true }).catch(() => null);
  return (
    <main className="grid min-h-screen place-items-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center gap-3 bg-navy-900 px-6 py-5 text-white"><ShieldCheck className="h-8 w-8 fill-brand-500" /><div><p className="text-xl font-bold">Validate</p><p className="text-xs text-slate-300">Report authenticity check · রিপোর্ট যাচাই</p></div></div>
        {!r ? (
          <div className="p-6 text-center"><ShieldAlert className="mx-auto h-12 w-12 text-red-500" /><p className="mt-3 text-lg font-semibold">Report not found</p><p className="text-sm text-slate-600">This QR code does not match any report issued by Validate. Treat the document as unverified.</p></div>
        ) : (
          <div className="p-6">
            <div className={`flex items-center gap-3 rounded-xl p-4 ${r.status === 'valid' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>
              {r.status === 'valid' ? <CheckCircle2 className="h-8 w-8" /> : <ShieldAlert className="h-8 w-8" />}
              <div><p className="font-bold">{r.status === 'valid' ? 'Genuine report — current version' : 'Superseded — a newer version exists'}</p><p className="text-sm">{r.status === 'valid' ? 'এই রিপোর্টটি Validate কর্তৃক ইস্যু করা।' : 'এই রিপোর্টের নতুন সংস্করণ আছে।'}</p></div>
            </div>
            <dl className="mt-5 grid grid-cols-2 gap-y-3 text-sm">
              <dt className="text-slate-500">Report ID</dt><dd className="font-mono text-xs">{r.reportId.slice(0, 8).toUpperCase()} · v{r.version}</dd>
              <dt className="text-slate-500">Organisation</dt><dd>{r.organization}</dd>
              <dt className="text-slate-500">Outcome</dt><dd className="font-semibold">{r.outcomeLabel?.en ?? '—'}<span className="block font-normal text-slate-500">{r.outcomeLabel?.bn}</span></dd>
              <dt className="text-slate-500">Date</dt><dd>{new Date(r.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' })}</dd>
              <dt className="text-slate-500">PDF fingerprint</dt><dd className="break-all font-mono text-[10px] text-slate-500">{r.sha256}</dd>
            </dl>
            <p className="mt-5 text-xs text-slate-500">This page never shows personal data. Compare the report ID and organisation with the printed PDF.</p>
          </div>
        )}
      </div>
    </main>
  );
}
