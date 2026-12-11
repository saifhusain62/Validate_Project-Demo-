'use client';
import { Landmark } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/card';
import { useUi } from '@/lib/ui-context';
import { fmt } from '@/lib/utils';

const COLORS = ['#2563eb', '#dc2626', '#16a34a', '#0d9488', '#7c3aed'];

export function TopOrgs({ orgs }: { orgs: Array<{ name: string; cases: number; completed: number }> }) {
  const { t } = useUi();
  return (
    <Card>
      <CardHeader title={t('topOrgs')} />
      <table className="mt-2 w-full text-sm">
        <caption className="sr-only">{t('topOrgs')}</caption>
        <tbody>
          {orgs.length === 0 && <tr><td className="p-5 text-slate-500">No organisations with cases yet.</td></tr>}
          {orgs.map((o, i) => (
            <tr key={o.name} className="border-t border-slate-100">
              <td className="w-8 py-3 pl-5 font-medium text-red-500">{i + 1}</td>
              <td className="py-3"><span className="flex items-center gap-3"><span className="grid h-8 w-8 place-items-center rounded-full" style={{ background: `${COLORS[i]}18`, color: COLORS[i] }}><Landmark className="h-4 w-4" aria-hidden /></span>{o.name}</span></td>
              <td className="py-3 text-right font-semibold tabular-nums">{fmt(o.cases)}</td>
              <td className="py-3 pr-5 text-right text-xs text-emerald-600">{fmt(o.completed)} done</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
