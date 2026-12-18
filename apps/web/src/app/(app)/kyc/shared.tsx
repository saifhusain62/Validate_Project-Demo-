import { Badge } from '@/components/ui';

export interface KycSummary { id: string; fullName: string; nidLast4: string; status: string; createdAt: string; checkedAt: string | null; sentToPoliceAt: string | null; policeAt: string | null; aiReason: string | null; bank?: string | null }
export interface MatchRow { typed: string; card: string; ok: boolean; score?: number; state?: 'match' | 'mismatch' | 'unsure'; reads?: string[] }
export interface KycDetail extends KycSummary {
  nid: string; phone: string; address: string; aiModel: string | null; policeNote: string | null;
  extracted: { nameEn: string; nameBn: string; nidNumber: string; dateOfBirth: string; fatherName: string; motherName: string; address: string; tamperingSigns: string[]; ocr?: { nid: string; nameEn: string; nameBn: string; address: string } | null } | null;
  matchResult: { name: MatchRow; nid: MatchRow; address: MatchRow } | null;
  nidFrontUrl: string | null; nidBackUrl: string | null; nidOnePicture?: boolean;
}

export const KYC_STATUS: Record<string, { label: string; tone: 'green' | 'red' | 'amber' | 'blue' | 'slate' | 'violet' }> = {
  draft: { label: 'NID not uploaded', tone: 'slate' },
  checking: { label: 'Checking…', tone: 'blue' },
  passed: { label: 'Passed', tone: 'green' },
  fraud: { label: 'Fraud', tone: 'red' },
  unreadable: { label: 'Needs manual check', tone: 'amber' },
  sent_to_police: { label: 'With police', tone: 'violet' },
  police_verified: { label: 'Police verified', tone: 'green' },
  police_rejected: { label: 'Police rejected', tone: 'red' },
};
export const KycBadge = ({ status }: { status: string }) => { const s = KYC_STATUS[status] ?? { label: status, tone: 'slate' as const }; return <Badge tone={s.tone}>{s.label}</Badge>; };

/** Typed details vs what the system read on the NID card, field by field. */
export function MatchTable({ d }: { d: KycDetail }) {
  const m = d.matchResult;
  const st = (r?: MatchRow) => (r ? r.state ?? (r.ok ? 'match' : 'mismatch') : undefined);
  const rows: Array<[string, string, string | undefined, 'match' | 'mismatch' | 'unsure' | undefined, number | undefined]> = [
    ['Name', d.fullName, m?.name.card ?? d.extracted?.nameEn, st(m?.name), m?.name.score],
    ['NID number', d.nid, m?.nid.card ?? d.extracted?.nidNumber, st(m?.nid), undefined],
    ['Address', d.address, m?.address.card ?? d.extracted?.address, st(m?.address), m?.address.score],
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr><th className="px-4 py-2">Field</th><th className="px-4 py-2">Entered by accountant</th><th className="px-4 py-2">Read from NID card</th><th className="px-4 py-2">Result</th></tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(([label, typed, card, state, score]) => (
            <tr key={label} className={state === 'mismatch' ? 'bg-red-50/60' : state === 'unsure' ? 'bg-amber-50/60' : ''}>
              <td className="px-4 py-3 font-medium">{label}</td>
              <td className="px-4 py-3">{typed}</td>
              <td className="px-4 py-3">{card || <span className="text-slate-400">—</span>}</td>
              <td className="px-4 py-3">{state === undefined ? <span className="text-slate-400">not checked</span>
                : state === 'match' ? <Badge tone="green">✓ Match{score !== undefined ? ` ${score}%` : ''}</Badge>
                : state === 'unsure' ? <Badge tone="amber">? Not read clearly</Badge>
                : <Badge tone="red">✗ Mismatch{score !== undefined ? ` ${score}%` : ''}</Badge>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function NidImages({ d }: { d: KycDetail }) {
  if (!d.nidFrontUrl && !d.nidBackUrl) return <p className="p-5 text-sm text-slate-500">No NID images uploaded yet.</p>;
  return (
    <div className="grid gap-4 p-5 md:grid-cols-2">
      {(d.nidOnePicture ? [['(both sides)', d.nidFrontUrl]] as const : [['Front', d.nidFrontUrl], ['Back', d.nidBackUrl]] as const).map(([side, url]) => (
        <figure key={side} className="rounded-xl border border-slate-200 bg-slate-50 p-2">
          {url ? <a href={url} target="_blank" rel="noopener"><img src={url} alt={`NID ${side.toLowerCase()}`} className="max-h-80 w-full rounded-lg object-contain" /></a>
            : <div className="flex h-40 items-center justify-center text-sm text-slate-400">not uploaded</div>}
          <figcaption className="mt-1 text-center text-xs text-slate-500">NID {side} {url && '· click to open full size'}</figcaption>
        </figure>
      ))}
    </div>
  );
}

export function ExtractedExtra({ d }: { d: KycDetail }) {
  const x = d.extracted; if (!x) return null;
  const extra = [['Name (Bangla)', x.nameBn], ['Date of birth', x.dateOfBirth], ['Father', x.fatherName], ['Mother', x.motherName]].filter(([, v]) => v);
  if (!extra.length && !x.tamperingSigns?.length && !x.ocr) return null;
  return (
    <div className="border-t border-slate-100 px-5 py-4 text-sm">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Also read from the card</p>
      <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">{extra.map(([k, v]) => <div key={k} className="flex gap-2"><dt className="text-slate-500">{k}:</dt><dd>{v}</dd></div>)}</dl>
      {x.tamperingSigns?.length > 0 && <p className="mt-2 text-amber-700">AI noticed: {x.tamperingSigns.join('; ')}</p>}
      {x.ocr && (
        <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
          <p className="mb-1 font-semibold uppercase tracking-wide text-slate-500">Text recognition (OCR) read</p>
          <p>Name: {x.ocr.nameEn || '—'}{x.ocr.nameBn ? ` · ${x.ocr.nameBn}` : ''} · NID: {x.ocr.nid || '—'}</p>
          <p>Address: {x.ocr.address || '—'}</p>
        </div>
      )}
    </div>
  );
}
