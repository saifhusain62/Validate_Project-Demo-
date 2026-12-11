'use client';
import { useState } from 'react';
import { ExternalLink, FileDown, Loader2 } from 'lucide-react';
import { reportLink, invoiceLink } from '@/app/(app)/actions';

/**
 * Fetches a fresh 5-minute signed URL, then shows it as a link. (Opening a window after an
 * await is blocked by popup blockers, so the user clicks the link themselves.)
 */
export function ReportButton({ caseId, invoiceId, label = 'Report PDF' }: { caseId?: string; invoiceId?: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (url) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" data-testid="signed-pdf-link" onClick={() => setTimeout(() => setUrl(null), 500)}
        className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-brand-500">
        <ExternalLink className="h-3.5 w-3.5" />Open PDF
      </a>
    );
  }
  return (
    <span className="inline-flex flex-col">
      <button type="button" disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 disabled:opacity-60"
        onClick={async () => {
          setBusy(true); setErr(null);
          const r = caseId ? await reportLink(caseId) : await invoiceLink(invoiceId!);
          setBusy(false);
          if (r.ok && r.data) { setUrl(r.data.url); setTimeout(() => setUrl(null), 280_000); } else setErr(r.ok ? 'Not ready' : r.error);
        }}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}{label}
      </button>
      {err && <span className="mt-1 text-xs text-red-600">{err}</span>}
    </span>
  );
}
