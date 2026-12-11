'use client';
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardHeader } from '@/components/ui/card';
import { useUi } from '@/lib/ui-context';

export function TrendChart({ trend }: { trend: Array<{ d: string; total: number; verified: number }> }) {
  const { t } = useUi();
  return (
    <Card>
      <CardHeader
        title={t('trend')}
        action={
          <div className="flex gap-4 text-sm">
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-brand-500" />{t('total')}</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />{t('verified')}</span>
          </div>
        }
      />
      <div className="h-64 p-3 pr-5">
        <ResponsiveContainer>
          <ComposedChart data={trend} margin={{ top: 16, left: -12 }}>
            <defs>
              <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity={0.18} />
                <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="#eef2f7" vertical />
            <XAxis dataKey="d" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
            <YAxis tickFormatter={(v: number) => (v >= 1000 ? `${v / 1000}k` : String(v))} allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0', background: '#10203f', color: '#fff' }} itemStyle={{ color: '#fff' }} />
            <Area type="monotone" dataKey="verified" stroke="none" fill="url(#trendFill)" isAnimationActive={false} />
            <Line type="monotone" dataKey="total" name={t('total')} stroke="#3b82f6" strokeWidth={2.5} dot={{ r: 4, fill: '#3b82f6' }} isAnimationActive={false} />
            <Line type="monotone" dataKey="verified" name={t('verified')} stroke="#10b981" strokeWidth={2.5} dot={{ r: 4, fill: '#10b981' }} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}
