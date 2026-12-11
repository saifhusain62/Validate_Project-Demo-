'use client';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/card';
import { useUi } from '@/lib/ui-context';

const CHECKS = ['Data Encryption (AES-256-GCM)', '2FA Enforced for Staff', 'Append-only Audit Logging', 'Tenant Isolation (RLS)'];

export function SecurityPanel() {
  const { t } = useUi();
  return (
    <Card className="relative overflow-hidden">
      <ShieldCheck className="pointer-events-none absolute -bottom-8 -right-8 h-40 w-40 text-emerald-50" strokeWidth={1.2} aria-hidden />
      <CardHeader title={t('security')} />
      <div className="relative flex gap-4 p-5">
        <span className="grid h-16 w-16 shrink-0 place-items-center rounded-full bg-emerald-50"><ShieldCheck className="h-9 w-9 text-emerald-600" /></span>
        <div>
          <p className="font-semibold">{t('allChecks')}</p>
          <p className="text-sm text-slate-600">{t('secBody')}</p>
        </div>
      </div>
      <ul className="relative space-y-2 px-5 pb-5 text-sm">
        {CHECKS.map((c) => <li key={c} className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-500" />{c}</li>)}
      </ul>
    </Card>
  );
}
