'use client';
import { useState } from 'react';
import { ExternalLink, Eye, X } from 'lucide-react';

export function PreviewButton({
  url,
  mime,
  title,
  subtitle,
}: {
  url: string;
  mime: string | null;
  title: string;
  subtitle: string;
}) {
  const [open, setOpen] = useState(false);
  const isPdf = mime === 'application/pdf';

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
      >
        <Eye className="h-3.5 w-3.5" /> Preview
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b px-5 py-3">
              <div>
                <h3 className="font-semibold text-slate-900">{title}</h3>
                <p className="text-xs text-slate-500">{subtitle}</p>
              </div>
              <div className="flex items-center gap-3">
                <a
                  href={url}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline"
                >
                  Open tab <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close preview"
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-50 p-4">
              {isPdf ? (
                <iframe src={url} title={title} className="h-[72vh] w-full rounded-lg border bg-white" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt={title} className="mx-auto max-h-[72vh] rounded-lg border bg-white object-contain" />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
