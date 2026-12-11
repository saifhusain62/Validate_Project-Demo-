'use client';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { Card, CardHeader } from '@/components/ui/card';
import { useUi } from '@/lib/ui-context';
import { fmt } from '@/lib/utils';

export function OverviewDonut({ b }: { b: { verified: number; notGenuine: number; unable: number; refused: number; open: number } }) {
  const { t } = useUi();
  const rows = [
    { key: 'verified' as const, label: t('verified'), value: b.verified, color: '#10b981' },
    { key: 'notGenuine' as const, label: t('notGenuine'), value: b.notGenuine, color: '#ef4444' },
    { key: 'unable' as const, label: t('unable'), value: b.unable, color: '#f59e0b' },
    { key: 'refused' as const, label: t('refusedLbl'), value: b.refused, color: '#94a3b8' },
    { key: 'pending' as const, label: t('pending'), value: b.open, color: '#e2e8f0' },
  ];
  const total = rows.reduce((s, r) => s + r.value, 0);
  const done = b.verified + b.notGenuine + b.unable;
  const rate = done ? ((b.verified / done) * 100).toFixed(1) : '0.0';
  return (
    <Card>
      <CardHeader title={t('overview')} />
      <div className="flex flex-col items-center gap-6 p-5 sm:flex-row">
        <div className="relative h-48 w-48 shrink-0">
          <ResponsiveContainer>
            <PieChart>
              <Pie data={total ? rows : [{ key: 'none', value: 1, color: '#e2e8f0', label: '' }]} dataKey="value" innerRadius={62} outerRadius={92} startAngle={90} endAngle={-270} stroke="none" isAnimationActive={false}>
                {(total ? rows : [{ color: '#e2e8f0', key: 'none' }]).map((r) => <Cell key={r.key} fill={r.color} />)}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 grid place-items-center text-center">
            <div><p className="text-2xl font-bold">{rate}%</p><p className="text-xs text-slate-600">{t('successRate')}</p></div>
          </div>
        </div>
        <ul className="w-full space-y-4 text-sm">
          {rows.map((r) => (
            <li key={r.key} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: r.color }} />{r.label}</span>
              <span className="font-medium tabular-nums">{fmt(r.value)} <span className="text-slate-500">({total ? ((r.value / total) * 100).toFixed(1) : '0.0'}%)</span></span>
            </li>
          ))}
        </ul>
      </div>
      <p className="px-5 pb-4 text-xs text-slate-500">{t('humanNote')}</p>
    </Card>
  );
}
