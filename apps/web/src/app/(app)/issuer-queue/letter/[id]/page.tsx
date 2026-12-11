import { api } from '@/lib/server/api';
import { Card, PageHeader } from '@/components/ui';

export default async function LetterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const text = await api<string>(`/v1/ops/issuer-requests/${id}/letter`);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Verification request letter" subtitle="Copy into your email or print on letterhead." />
      <Card className="p-6"><pre className="whitespace-pre-wrap font-serif text-sm leading-relaxed">{text}</pre></Card>
    </div>
  );
}
