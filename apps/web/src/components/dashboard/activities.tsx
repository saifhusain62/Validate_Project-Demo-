'use client';
import { AlertTriangle, CheckCircle2, FileUp, ShieldCheck, UserCheck } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/card';
import { useUi } from '@/lib/ui-context';

const STYLE: Record<string, { icon: typeof CheckCircle2; cls: string; label: string }> = {
  'case.approved': { icon: CheckCircle2, cls: 'bg-emerald-50 text-emerald-600', label: 'Decision approved' },
  'report.generated': { icon: ShieldCheck, cls: 'bg-violet-50 text-violet-600', label: 'Report generated' },
  'batch.submitted': { icon: FileUp, cls: 'bg-brand-50 text-brand-600', label: 'Batch submitted' },
  'batch.uploaded': { icon: FileUp, cls: 'bg-brand-50 text-brand-600', label: 'Staff list uploaded' },
  'case.flagged': { icon: AlertTriangle, cls: 'bg-amber-50 text-amber-500', label: 'Document flagged for review' },
  'case.mismatch': { icon: AlertTriangle, cls: 'bg-amber-50 text-amber-500', label: 'Identity mismatch for review' },
  'consent.given': { icon: UserCheck, cls: 'bg-emerald-50 text-emerald-600', label: 'Employee gave consent' },
  'case.reply': { icon: ShieldCheck, cls: 'bg-violet-50 text-violet-600', label: 'Outcome proposed' },
};
const ago = (d: string) => {
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

export function Activities({ items }: { items: Array<{ id: string; action: string; entityId: string; at: string }> }) {
  const { t } = useUi();
  return (
    <Card>
      <CardHeader title={t('activities')} />
      <ul className="space-y-1 p-3">
        {items.length === 0 && <li className="p-4 text-sm text-slate-500">No activity yet.</li>}
        {items.map((a) => {
          const s = STYLE[a.action] ?? { icon: ShieldCheck, cls: 'bg-slate-100 text-slate-600', label: a.action };
          return (
            <li key={a.id} className="flex items-start gap-3 rounded-lg p-2">
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${s.cls}`}><s.icon className="h-5 w-5" aria-hidden /></span>
              <div className="text-sm">
                <p className="font-semibold">{s.label}</p>
                <p className="font-mono text-xs text-slate-600">#{a.entityId.slice(0, 8).toUpperCase()}</p>
                <p className="text-xs text-slate-500">{ago(a.at)}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
