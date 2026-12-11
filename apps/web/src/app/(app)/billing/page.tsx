import { api } from '@/lib/server/api';
import { Card, PageHeader, StatusBadge, Table, Td } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { ReportButton } from '@/components/report-button';
import { GenerateForm, PaidForm } from './billing-forms';

interface Invoice { id: string; period: string; subtotalBdt: number; passThroughBdt: number; vatBdt: number; totalBdt: number; status: string; pdfKey: string | null; paidAt: string | null; createdAt: string; organization?: { name: string } }
const tk = (n: number) => `৳ ${n.toLocaleString('en-US')}`;

export default async function BillingPage() {
  const me = await api<{ role: string }>('/v1/me');
  const admin = me.role === 'RELYN_ADMIN';
  const invoices = await api<Invoice[]>(admin ? '/v1/admin/invoices' : '/v1/invoices');
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title={admin ? 'Billing' : 'Invoices'} subtitle="A usage record is written when a case reaches a final outcome. Monthly invoices: service fees + VAT + issuer fees passed through at cost. Payment by bank transfer." />
      {admin && <Card className="p-5"><GenerateForm /></Card>}
      <Card>
        <Table head={[...(admin ? ['Organisation'] : []), 'Period', 'Service fees', 'VAT', 'Issuer fees', 'Total', 'Status', 'PDF', ...(admin ? [''] : [])]} empty="No invoices yet.">
          {invoices.map((i) => (
            <tr key={i.id}>
              {admin && <Td className="font-medium">{i.organization?.name}</Td>}
              <Td>{i.period}</Td><Td className="tabular-nums">{tk(i.subtotalBdt)}</Td><Td className="tabular-nums">{tk(i.vatBdt)}</Td><Td className="tabular-nums">{tk(i.passThroughBdt)}</Td>
              <Td className="font-semibold tabular-nums">{tk(i.totalBdt)}</Td><Td><StatusBadge value={i.status} />{i.paidAt && <p className="text-xs text-slate-500">{fmtDate(i.paidAt)}</p>}</Td>
              <Td>{!admin && i.pdfKey ? <ReportButton invoiceId={i.id} label="PDF" /> : admin ? <span className="text-xs text-slate-500">in customer portal</span> : '—'}</Td>
              {admin && <Td>{i.status !== 'paid' && <PaidForm id={i.id} />}</Td>}
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
