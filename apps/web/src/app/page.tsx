import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { readSession } from '@/lib/server/session';
import { env } from '@/lib/server/env';
import { LoginForm } from './login-form';

export const dynamic = 'force-dynamic';

export default async function Home({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await readSession()) redirect('/dashboard');
  const { error } = await searchParams;
  return (
    <main className="grid min-h-screen place-items-center bg-navy-900 px-6">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-xl">
        <ShieldCheck className="mx-auto h-14 w-14 fill-brand-500 text-white" />
        <h1 className="mt-4 text-3xl font-bold">Validate</h1>
        <p className="mt-2 text-slate-600">Certificate verification for banks and financial institutions in Bangladesh.</p>
        {error && <p className="mt-4 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error === 'access' ? 'Your account does not have access (it may be deactivated). Contact your administrator.' : error === 'mfa' ? 'Two-factor sign-in could not be confirmed. Please sign in again with your authenticator code.' : 'Sign-in did not complete. Please try again.'}</p>}
        {env.devLogin ? <LoginForm /> : <Link href="/auth/login" className="mt-6 inline-flex w-full justify-center rounded-lg bg-brand-600 px-4 py-3 font-semibold text-white hover:bg-brand-500">Sign in</Link>}
        <p className="mt-4 text-xs text-slate-500">Staff sign in with their Validate account. Employees use the link sent to them by SMS — no account needed.</p>
      </div>
    </main>
  );
}
