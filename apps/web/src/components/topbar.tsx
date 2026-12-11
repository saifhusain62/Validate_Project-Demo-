'use client';
import { LogOut, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useUi } from '@/lib/ui-context';
import { setLanguage } from '@/app/(app)/actions';

const roleLabel = (r: string) => r.toLowerCase().split('_').map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');

export function Topbar() {
  const { name, role, lang, t } = useUi();
  const router = useRouter();
  return (
    <header className="flex items-center gap-4 border-b border-slate-200 bg-white px-6 py-4 lg:px-8">
      <form className="relative flex max-w-xl flex-1 items-center" action="/employees" role="search">
        <label htmlFor="q" className="sr-only">Search</label>
        <Search className="absolute left-4 h-5 w-5 text-slate-400" aria-hidden />
        <input id="q" name="search" type="search" placeholder={t('search')} className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-12 pr-4 text-sm placeholder:text-slate-400 focus:bg-white" />
      </form>
      <div className="ml-auto flex items-center gap-3">
        <button onClick={async () => { await setLanguage(lang === 'en' ? 'bn' : 'en'); router.refresh(); }}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50" aria-label="Switch language">
          {lang === 'en' ? 'বাংলা' : 'EN'}
        </button>
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-full bg-gradient-to-br from-brand-500 to-navy-700 text-sm font-semibold text-white" aria-hidden>
            {name.split(' ').map((p) => p[0]).slice(0, 2).join('')}
          </div>
          <div className="hidden leading-tight md:block">
            <p className="text-sm font-semibold">{name}</p>
            <p className="text-xs text-slate-500">{roleLabel(role)}</p>
          </div>
        </div>
        <form action="/auth/logout" method="post">
          <button className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" title={t('signOut')} aria-label={t('signOut')}><LogOut className="h-5 w-5" /></button>
        </form>
      </div>
    </header>
  );
}
