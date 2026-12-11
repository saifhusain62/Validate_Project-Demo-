'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { navForRole } from '@/lib/navigation';
import { useUi } from '@/lib/ui-context';
import { cn } from '@/lib/utils';
import { ICONS } from './icons';

export function Sidebar() {
  const path = usePathname();
  const { role, t, orgName } = useUi();
  return (
    <aside className="hidden w-64 shrink-0 flex-col bg-navy-900 text-slate-300 lg:flex">
      <div className="flex items-center gap-3 px-6 py-6">
        <ShieldCheck className="h-10 w-10 fill-brand-500 text-white" strokeWidth={2.2} aria-hidden />
        <div>
          <p className="text-2xl font-bold leading-none text-white">Validate</p>
          <p className="mt-1 text-xs text-slate-400">Certificate Verification</p>
        </div>
      </div>
      <nav className="flex-1 space-y-1 px-3" aria-label="Main">
        {navForRole(role).map((n) => {
          const Icon = ICONS[n.icon]!;
          const active = path === n.href || path.startsWith(`${n.href}/`);
          return (
            <Link key={n.href} href={n.href} aria-current={active ? 'page' : undefined}
              className={cn('flex items-center gap-3 rounded-lg px-4 py-2.5 text-[15px] transition-colors',
                active ? 'bg-brand-600 font-medium text-white shadow-lg shadow-brand-600/30' : 'hover:bg-navy-800 hover:text-white')}>
              <Icon className="h-5 w-5" aria-hidden />{t(n.key)}
            </Link>
          );
        })}
      </nav>
      <div className="mx-4 mb-4 rounded-xl border border-navy-700 bg-navy-950/40 p-4">
        <div className="flex items-center gap-3">
          <ShieldCheck className="h-8 w-8 text-emerald-400" aria-hidden />
          <div>
            <p className="text-sm font-semibold text-white">{orgName ?? 'Relyn'}</p>
            <p className="text-xs text-emerald-400">{t('online')}</p>
          </div>
        </div>
      </div>
      <p className="border-t border-navy-700 px-6 py-4 text-xs text-slate-500">Validate v1.0.0 · MVP</p>
    </aside>
  );
}
