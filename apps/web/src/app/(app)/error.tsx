'use client';
import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-card">
      <ShieldAlert className="mx-auto h-12 w-12 text-amber-500" />
      <h1 className="mt-3 text-xl font-bold">This page isn’t available</h1>
      <p className="mt-2 text-sm text-slate-600">It may not exist, or your role doesn’t include it. If you think this is wrong, ask your administrator.</p>
      {error.digest && <p className="mt-2 font-mono text-xs text-slate-400">ref {error.digest}</p>}
      <div className="mt-5 flex justify-center gap-2">
        <button onClick={reset} className="rounded-lg border px-4 py-2 text-sm">Try again</button>
        <Link href="/dashboard" className="rounded-lg bg-brand-600 px-4 py-2 text-sm text-white">Dashboard</Link>
      </div>
    </div>
  );
}
