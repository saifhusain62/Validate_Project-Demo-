'use client';
import { useFormStatus } from 'react-dom';
import { Loader2 } from 'lucide-react';
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

export { Card, CardHeader } from './card';
export { Button } from './button';

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const TONE: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200', red: 'bg-red-50 text-red-700 ring-red-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200', blue: 'bg-brand-50 text-brand-600 ring-brand-100',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200', slate: 'bg-slate-100 text-slate-700 ring-slate-200',
};
export function Badge({ tone = 'slate', children, className }: { tone?: keyof typeof TONE; children: ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', TONE[tone], className)}>{children}</span>;
}

const STATE_TONE: Record<string, keyof typeof TONE> = {
  verified: 'green', passed: 'green', completed: 'green', clean: 'green', active: 'green', paid: 'green', responded: 'green', confirmed: 'green', valid: 'green',
  not_genuine: 'red', failed: 'red', infected: 'red', deactivated: 'red', overdue: 'red', not_found: 'red', mismatch: 'red', superseded: 'red',
  flagged: 'amber', IN_REVIEW: 'amber', unable_to_verify: 'amber', OUTCOME_PROPOSED: 'violet', in_review: 'amber', awaiting_consent: 'slate', invited: 'amber', issued: 'blue', sent: 'blue',
  cleared: 'blue', ISSUER_PENDING: 'blue', AI_CHECK: 'blue', IDENTITY_CHECK: 'blue', in_progress: 'blue', processing: 'blue', consenting: 'slate',
  consent_refused: 'slate', withdrawn: 'slate', CONSENT_REFUSED: 'slate', WITHDRAWN: 'slate', FINAL: 'green', draft: 'slate', pending: 'slate',
};
import { human } from '@/lib/format';
export function StatusBadge({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="text-slate-400">—</span>;
  return <Badge tone={STATE_TONE[value] ?? 'slate'}>{human(value)}</Badge>;
}

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: ReactNode }) {
  const hasRows = Array.isArray(children) ? children.length > 0 : !!children;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
          <tr>{head.map((h, i) => <th key={i} scope="col" className="whitespace-nowrap px-4 py-3 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
      {!hasRows && <div className="px-4 py-10 text-center text-sm text-slate-500">{empty ?? 'Nothing here yet.'}</div>}
    </div>
  );
}
export const Td = ({ className, ...p }: HTMLAttributes<HTMLTableCellElement>) => <td className={cn('px-4 py-3 align-middle', className)} {...p} />;

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}
const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm placeholder:text-slate-400 focus:border-brand-500 disabled:bg-slate-50';
export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input className={cn(inputCls, className)} {...p} />;
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={cn(inputCls, 'min-h-20', className)} {...p} />;
export const Select = ({ className, ...p }: SelectHTMLAttributes<HTMLSelectElement>) => <select className={cn(inputCls, className)} {...p} />;

export function SubmitButton({ children, variant = 'solid', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'solid' | 'outline' | 'danger' }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit" disabled={pending || p.disabled}
      className={cn('inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-60',
        variant === 'solid' && 'bg-brand-600 text-white hover:bg-brand-500', variant === 'outline' && 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
        variant === 'danger' && 'bg-red-600 text-white hover:bg-red-500', className)}
      {...p}
    >
      {pending && <Loader2 className="h-4 w-4 animate-spin" />}{children}
    </button>
  );
}

export function FormMessage({ state }: { state: { ok: boolean; error?: string; message?: string } | null | undefined }) {
  if (!state) return null;
  if (!state.ok) return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>;
  return state.message ? <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{state.message}</p> : null;
}

export function Stat({ label, value, tone = 'slate' }: { label: string; value: ReactNode; tone?: 'slate' | 'green' | 'red' | 'amber' | 'blue' }) {
  const c = { slate: 'text-slate-900', green: 'text-emerald-600', red: 'text-red-600', amber: 'text-amber-600', blue: 'text-brand-600' }[tone];
  return <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-card"><p className="text-xs text-slate-500">{label}</p><p className={cn('mt-1 text-2xl font-bold tabular-nums', c)}>{value}</p></div>;
}

