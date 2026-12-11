'use client';
import { useParams } from 'next/navigation';
import { notFound } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { NAV } from '@/lib/navigation';
import { useSession } from '@/lib/session';

export default function SectionPlaceholder() {
  const { section } = useParams<{ section: string }>();
  const { t } = useSession();
  const item = NAV.find((n) => n.href === `/${section}`);
  if (!item) notFound();
  return (
    <Card className="mx-auto max-w-2xl p-10 text-center">
      <h1 className="text-2xl font-bold">{t(item.key)}</h1>
      <p className="mt-2 text-slate-600">{t('comingSoon')} Sprint {item.sprint}.</p>
    </Card>
  );
}
