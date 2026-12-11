'use client';
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, Clock3, FileText } from 'lucide-react';

const KPI_ICONS = { file: FileText, check: CheckCircle2, alert: AlertTriangle, clock: Clock3 };
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { cn, fmt } from '@/lib/utils';

const TONES = {
  blue: { bg: 'from-brand-50 to-white border-brand-100', icon: 'bg-brand-600', stroke: '#3b82f6' },
  green: { bg: 'from-emerald-50 to-white border-emerald-100', icon: 'bg-emerald-500', stroke: '#10b981' },
  amber: { bg: 'from-amber-50 to-white border-amber-100', icon: 'bg-amber-500', stroke: '#f59e0b' },
  violet: { bg: 'from-violet-50 to-white border-violet-100', icon: 'bg-violet-500', stroke: '#8b5cf6' },
};

export function KpiCard({ label, value, delta, icon, tone, spark }: {
  label: string; value: number; delta: number; icon: keyof typeof KPI_ICONS; tone: keyof typeof TONES; spark: number[];
}) {
  const t = TONES[tone];
  const Icon = KPI_ICONS[icon];
  const up = delta >= 0;
  return (
    <div className={cn('relative overflow-hidden rounded-2xl border bg-gradient-to-br p-5 shadow-card', t.bg)}>
      <div className="flex items-start gap-4">
        <div className={cn('grid h-12 w-12 shrink-0 place-items-center rounded-xl text-white', t.icon)}>
          <Icon className="h-6 w-6" aria-hidden />
        </div>
        <div>
          <p className="text-sm text-slate-600">{label}</p>
          <p className="text-3xl font-bold tracking-tight">{fmt(value)}</p>
          <p className={cn('mt-1 flex items-center gap-1 text-sm font-medium', up ? 'text-emerald-600' : 'text-red-500')}>
            {up ? <ArrowUp className="h-4 w-4" /> : <ArrowDown className="h-4 w-4" />}
            {Math.abs(delta)}%
          </p>
        </div>
      </div>
      <div className="absolute bottom-3 right-3 h-14 w-28" aria-hidden>
        <ResponsiveContainer>
          <AreaChart data={spark.map((v, i) => ({ i, v }))}>
            <defs>
              <linearGradient id={`g-${tone}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={t.stroke} stopOpacity={0.35} />
                <stop offset="100%" stopColor={t.stroke} stopOpacity={0} />
              </linearGradient>
            </defs>
            <Area type="monotone" dataKey="v" stroke={t.stroke} strokeWidth={2} fill={`url(#g-${tone})`} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
