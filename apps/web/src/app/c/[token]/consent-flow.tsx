'use client';
import { useState, useTransition } from 'react';
import { Camera, CheckCircle2, Loader2, Upload } from 'lucide-react';
import { confirmDetails, decide, uploadDocument, withdraw } from './actions';
import type { ConsentView } from './types';

/** Images are compressed in the browser to under 2 MB before upload (build plan M3). */
async function compress(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size < 1.5 * 1024 * 1024) return file;
  const bmp = await createImageBitmap(file);
  let scale = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  for (let q = 0.85; q >= 0.4; q -= 0.1) {
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', q));
    if (blob && blob.size < 2 * 1024 * 1024) return new File([blob], 'certificate.jpg', { type: 'image/jpeg' });
    scale *= 0.85;
  }
  return file;
}

export function ConsentFlow({ token, initial }: { token: string; initial: ConsentView }) {
  const [v, setV] = useState(initial);
  const [lang, setLang] = useState<'bn' | 'en'>('bn');
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const t = v.text[lang];
  const L = (bn: string, en: string) => (lang === 'bn' ? bn : en);
  const run = (p: Promise<{ ok: boolean; data?: ConsentView; error?: string }>) => start(async () => {
    setErr(null); const r = await p; if (r.ok && r.data) setV(r.data); else setErr(r.error ?? 'Error');
  });

  const cert = v.certificate;
  return (
    <div className="space-y-4">
      <div className="flex justify-end gap-1 text-sm">
        {(['bn', 'en'] as const).map((l) => <button key={l} onClick={() => setLang(l)} className={`rounded-full px-3 py-1 ${lang === l ? 'bg-navy-900 text-white' : 'bg-white'}`}>{l === 'bn' ? 'বাংলা' : 'English'}</button>)}
      </div>

      {v.step === 'consent' && (
        <section className="rounded-xl bg-white p-5 shadow">
          <h1 className="text-xl font-bold">{t.title}</h1>
          <p className="mt-2 text-sm">{L(`প্রিয় ${v.firstName},`, `Dear ${v.firstName},`)}</p>
          <p className="mt-2 text-sm">{t.who}</p>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm">{t.what.map((w) => <li key={w}>{w}</li>)}</ul>
          {cert && <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm"><p className="font-medium">{L('যে সার্টিফিকেট যাচাই হবে', 'Certificate to be checked')}</p><p>{cert.level} · {lang === 'bn' && cert.issuerBn ? cert.issuerBn : cert.issuer} · {cert.passingYear}</p></div>}
          <p className="mt-4 text-sm text-slate-600">{t.retention}</p>
          <p className="mt-2 text-sm text-slate-600">{t.rights}</p>
          <p className="mt-2 text-xs text-slate-400">{L('সম্মতির সংস্করণ', 'Consent version')} {v.consentVersion}</p>
          <div className="mt-5 grid gap-2">
            <button disabled={pending} onClick={() => run(decide(token, 'give', v.consentVersion, lang))} className="rounded-lg bg-brand-600 py-3 font-semibold text-white disabled:opacity-60">{t.consent}</button>
            <button disabled={pending} onClick={() => { if (confirm(L('আপনি কি নিশ্চিত? আপনার নিয়োগকর্তাকে জানানো হবে।', 'Are you sure? Your employer will be told you refused.'))) run(decide(token, 'refuse', v.consentVersion, lang)); }} className="rounded-lg border border-slate-300 bg-white py-3 font-medium">{t.refuse}</button>
          </div>
        </section>
      )}

      {v.step === 'upload' && cert && (
        <>
          {v.purpose === 'consent' && <ConfirmCard token={token} cert={cert} L={L} onDone={setV} />}
          <section className="rounded-xl bg-white p-5 shadow">
            <h2 className="text-lg font-bold">{v.purpose === 'reupload' ? L('নতুন ছবি পাঠান', 'Send a new photo') : L('সার্টিফিকেট আপলোড করুন', 'Upload your certificate')}</h2>
            <p className="mt-1 text-sm text-slate-600">{L('পুরো সার্টিফিকেটটি পরিষ্কার আলোতে তুলুন। PDF, JPG বা PNG, সর্বোচ্চ ১০ MB।', 'Photograph the whole certificate in good light. PDF, JPG or PNG, up to 10 MB.')}</p>
            <form className="mt-4 grid gap-2" onSubmit={async (e) => {
              e.preventDefault();
              const input = (e.currentTarget.elements.namedItem('file') as HTMLInputElement);
              const f = input.files?.[0]; if (!f) { setErr(L('ফাইল নির্বাচন করুন', 'Choose a file')); return; }
              const fd = new FormData(); fd.set('file', await compress(f));
              run(uploadDocument(token, fd));
            }}>
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 py-6 text-sm">
                <Camera className="h-5 w-5" />{L('ছবি তুলুন বা ফাইল বাছুন', 'Take a photo or choose a file')}
                <input name="file" type="file" accept="image/*,application/pdf" capture="environment" className="sr-only" onChange={(e) => setErr(e.target.files?.[0] ? null : err)} />
              </label>
              <button disabled={pending} className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 py-3 font-semibold text-white disabled:opacity-60">{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}{L('আপলোড', 'Upload')}</button>
            </form>
          </section>
        </>
      )}

      {v.step === 'done' && (
        <section className="rounded-xl bg-white p-5 text-center shadow">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
          <h2 className="mt-2 text-lg font-bold">{L('ধন্যবাদ!', 'Thank you!')}</h2>
          {v.result
            ? <p className="mt-2">{L('ফলাফল', 'Result')}: <b>{v.result.label[lang]}</b></p>
            : <p className="mt-2 text-sm text-slate-600">{L('আপনার সার্টিফিকেট যাচাই হচ্ছে। ফলাফল আপনার নিয়োগকর্তার কাছে যাবে; এই লিংকে আপনিও দেখতে পারবেন।', 'Your certificate is being verified. The result goes to your employer, and you can also see it on this link.')}</p>}
        </section>
      )}

      {(v.step === 'refused' || v.step === 'withdrawn') && (
        <section className="rounded-xl bg-white p-5 shadow"><p className="font-semibold">{v.step === 'refused' ? L('আপনি সম্মতি দেননি। আর কোনো প্রক্রিয়া হবে না।', 'You did not consent. Nothing further will be processed.') : L('আপনি সম্মতি প্রত্যাহার করেছেন। সব প্রক্রিয়া বন্ধ।', 'You withdrew consent. All processing has stopped.')}</p></section>
      )}

      {err && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{err}</p>}

      {v.canWithdraw && (
        <button disabled={pending} onClick={() => { if (confirm(L('সম্মতি প্রত্যাহার করবেন? যাচাই বন্ধ হয়ে যাবে।', 'Withdraw consent? Verification will stop.'))) run(withdraw(token)); }}
          className="w-full text-center text-sm text-red-700 underline">{L('সম্মতি প্রত্যাহার করুন', 'Withdraw consent')}</button>
      )}
      <p className="text-center text-xs text-slate-400">{L('লিংকের মেয়াদ', 'Link valid until')} {new Date(v.expiresAt).toLocaleDateString('en-GB')}</p>
    </div>
  );
}

function ConfirmCard({ token, cert, L, onDone }: { token: string; cert: NonNullable<ConsentView['certificate']>; L: (bn: string, en: string) => string; onDone: (v: ConsentView) => void }) {
  const [edit, setEdit] = useState(false);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  if (saved) return null;
  return (
    <section className="rounded-xl bg-white p-5 shadow">
      <h2 className="text-lg font-bold">{L('তথ্য মিলিয়ে নিন', 'Check the details')}</h2>
      <form className="mt-3 grid grid-cols-2 gap-3 text-sm" onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        start(async () => { const r = await confirmDetails(token, Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v)]))); if (r.ok && r.data) { onDone(r.data); setSaved(true); } });
      }}>
        <span className="text-slate-500">{L('রোল', 'Roll')}</span>{edit ? <input name="rollNo" defaultValue={cert.rollNo ?? ''} className="rounded border px-2" /> : <span>{cert.rollNo ?? '—'}</span>}
        <span className="text-slate-500">{L('রেজিস্ট্রেশন', 'Registration')}</span>{edit ? <input name="registrationNo" defaultValue={cert.registrationNo ?? ''} className="rounded border px-2" /> : <span>{cert.registrationNo ?? '—'}</span>}
        <span className="text-slate-500">{L('পাসের সাল', 'Passing year')}</span>{edit ? <input name="passingYear" type="number" defaultValue={cert.passingYear} className="rounded border px-2" /> : <span>{cert.passingYear}</span>}
        <span className="text-slate-500">{L('ফলাফল', 'Result')}</span>{edit ? <input name="result" defaultValue={cert.result ?? ''} className="rounded border px-2" /> : <span>{cert.result ?? '—'}</span>}
        <div className="col-span-2 mt-2 flex gap-2">
          <button disabled={pending} className="flex-1 rounded-lg bg-emerald-600 py-2 font-medium text-white">{edit ? L('সংশোধন সংরক্ষণ', 'Save corrections') : L('সব ঠিক আছে', 'All correct')}</button>
          {!edit && <button type="button" onClick={() => setEdit(true)} className="flex-1 rounded-lg border py-2">{L('সংশোধন করুন', 'Correct something')}</button>}
        </div>
      </form>
    </section>
  );
}
