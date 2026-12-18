import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { KpiCard } from '@/components/dashboard/kpi-card';
import { OverviewDonut } from '@/components/dashboard/overview-donut';
import { TrendChart } from '@/components/dashboard/trend-chart';
import { Activities } from '@/components/dashboard/activities';
import { TopOrgs } from '@/components/dashboard/top-orgs';
import { SecurityPanel } from '@/components/dashboard/security-panel';
import { AiPromo } from '@/components/dashboard/ai-promo';
import { api } from '@/lib/server/api';
import { readSession } from '@/lib/server/session';
import { dict } from '@/lib/i18n';

interface Summary {
  scope: 'tenant' | 'relyn';
  kpis: Record<'total' | 'verified' | 'flagged' | 'pending', { value: number; delta: number }>;
  breakdown: { verified: number; notGenuine: number; unable: number; refused: number; open: number };
  trend: Array<{ d: string; total: number; verified: number }>;
  activities: Array<{ id: string; action: string; entityId: string; at: string }>;
  topOrgs: Array<{ name: string; cases: number; completed: number }>;
}

/** Sparkline from the 7-day trend (real data, no decoration). */
const spark = (t: Summary['trend'], k: 'total' | 'verified') => t.map((x) => x[k]);

export default async function DashboardPage() {
  // accountants and police have their own start page
  const me = await api<{ role: string }>('/v1/me');
  if (me.role === 'ACCOUNTANT') redirect('/kyc');
  if (me.role === 'POLICE') redirect('/police');
  const [d, s] = await Promise.all([api<Summary>('/v1/dashboard/summary'), readSession()]);
  const t = dict[(await cookies()).get('lang')?.value === 'bn' ? 'bn' : 'en'];
  const flat = d.trend.map(() => 0);
  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{t.welcome}, {s?.name.split(' ')[0]}! <span aria-hidden>👋</span></h1>
        <p className="mt-1 text-slate-600">{d.scope === 'relyn' ? t.platform : t.yourOrg} · {t.subtitle}</p>
      </div>

      <section className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4" aria-label="Key metrics">
        <KpiCard label={t.totalCases} value={d.kpis.total.value} delta={d.kpis.total.delta} icon="file" tone="blue" spark={spark(d.trend, 'total')} />
        <KpiCard label={t.verified} value={d.kpis.verified.value} delta={d.kpis.verified.delta} icon="check" tone="green" spark={spark(d.trend, 'verified')} />
        <KpiCard label={t.flagged} value={d.kpis.flagged.value} delta={d.kpis.flagged.delta} icon="alert" tone="amber" spark={flat} />
        <KpiCard label={t.pending} value={d.kpis.pending.value} delta={d.kpis.pending.delta} icon="clock" tone="violet" spark={flat} />
      </section>

      <div className="grid gap-5 xl:grid-cols-[1fr_1fr_340px]">
        <div className="space-y-5 xl:col-span-2">
          <div className="grid gap-5 lg:grid-cols-2">
            <OverviewDonut b={d.breakdown} />
            <TrendChart trend={d.trend} />
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            {d.scope === 'relyn' ? <TopOrgs orgs={d.topOrgs} /> : <AiPromo />}
            <SecurityPanel />
          </div>
        </div>
        <div className="space-y-5">
          <Activities items={d.activities} />
          {d.scope === 'relyn' && <AiPromo />}
        </div>
      </div>
    </div>
  );
}
