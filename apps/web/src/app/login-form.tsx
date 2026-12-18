'use client';
import { useActionState } from 'react';
import { devLogin, type LoginState } from './login-actions';

const DEMO = [
  ['relyn.admin@validate.local', 'Relyn admin'],
  ['analyst.one@validate.local', 'Analyst'],
  ['orgadmin@padma.example', 'Org admin'],
  ['hr@padma.example', 'HR operator'],
  ['auditor@padma.example', 'Auditor'],
  ['accountant@padma.example', 'Accountant (new customers)'],
  ['police@validate.local', 'Police verification'],
] as const;

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(devLogin, null);
  return (
    <form action={action} className="mt-6 space-y-3 text-left">
      <label className="block text-sm font-medium text-slate-700">
        Email
        <input name="email" type="email" required autoComplete="username" defaultValue="relyn.admin@validate.local"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none" />
      </label>
      <label className="block text-sm font-medium text-slate-700">
        Password
        <input name="password" type="password" required autoComplete="current-password"
          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-brand-500 focus:outline-none" />
      </label>
      {state?.error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{state.error}</p>}
      <button type="submit" disabled={pending}
        className="w-full rounded-lg bg-brand-600 px-4 py-3 font-semibold text-white hover:bg-brand-500 disabled:opacity-60">
        {pending ? 'Signing in…' : 'Sign in'}
      </button>
      <details className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
        <summary className="cursor-pointer font-medium">Local demo accounts (password: Validate#Dev2026)</summary>
        <ul className="mt-2 space-y-1">{DEMO.map(([e, r]) => <li key={e}><span className="font-mono">{e}</span> — {r}</li>)}</ul>
      </details>
    </form>
  );
}
