'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { deleteKyc } from './actions';

/** Trash icon on a KYC row: asks for confirmation, then removes the application from the list. */
export function DeleteKycButton({ id, name, redirectTo }: { id: string; name: string; redirectTo?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" disabled={pending} title={`Delete ${name}`} aria-label={`Delete application of ${name}`}
        className="rounded-md p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
        onClick={() => {
          if (!window.confirm(`Delete the application of ${name}?\n\nIt disappears from the list. The audit log keeps a record of who deleted it.`)) return;
          setError('');
          start(async () => {
            const r = await deleteKyc(id);
            if (!r.ok) { setError(r.error); return; }
            if (redirectTo) router.push(redirectTo); else router.refresh();
          });
        }}>
        <Trash2 className={`h-4 w-4 ${pending ? 'animate-pulse' : ''}`} />
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}
