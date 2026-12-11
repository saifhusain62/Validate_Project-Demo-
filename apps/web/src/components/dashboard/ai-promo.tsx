'use client';
import { ArrowRight, FileSearch } from 'lucide-react';
import { useUi } from '@/lib/ui-context';

export function AiPromo() {
  const { t } = useUi();
  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-navy-800 to-brand-600 p-5 text-white shadow-card">
      <FileSearch className="absolute -bottom-3 -right-3 h-28 w-28 text-white/15" aria-hidden />
      <p className="font-semibold">{t('aiTitle')}</p>
      <p className="text-sm text-blue-100">{t('aiSub')}</p>
      <p className="mt-2 max-w-[85%] text-xs text-blue-100/90">{t('aiBody')}</p>
      <button className="mt-3 inline-flex items-center gap-1 rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-navy-900">
        {t('learnMore')} <ArrowRight className="h-3 w-3" />
      </button>
    </div>
  );
}
