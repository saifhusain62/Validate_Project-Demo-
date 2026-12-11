import { api } from '@/lib/server/api';
import { Card, CardHeader, PageHeader, StatusBadge, Table, Td } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { CreateOrgForm, DeactivateButton, InviteForm, OrgPricingForm } from './user-forms';

interface User { id: string; name: string; email: string; role: string; status: string; createdAt: string }
interface Org { id: string; name: string; type: string; plan: string; pricePerCheckBdt: number; status: string; createdAt: string; completedCases: number; _count: { users: number; batches: number; subjects: number } }

function Users({ users, admin }: { users: User[]; admin?: boolean }) {
  return (
    <Table head={['Name', 'Email', 'Role', 'Status', 'Since', '']}>
      {users.map((u) => (
        <tr key={u.id}><Td className="font-medium">{u.name}</Td><Td>{u.email}</Td><Td className="text-xs">{u.role.replace('_', ' ')}</Td><Td><StatusBadge value={u.status} /></Td><Td>{fmtDate(u.createdAt)}</Td>
          <Td className="text-right">{u.status !== 'deactivated' && <DeactivateButton userId={u.id} admin={admin} />}</Td></tr>
      ))}
    </Table>
  );
}

export default async function OrganizationPage() {
  const me = await api<{ role: string; orgName: string | null }>('/v1/me');
  if (me.role === 'RELYN_ADMIN') {
    const [orgs, staff] = await Promise.all([api<Org[]>('/v1/admin/organizations'), api<User[]>('/v1/admin/staff')]);
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <PageHeader title="Organisations & staff" subtitle="Create customer tenants, set their price per check, and manage Relyn analysts." />
        <Card className="p-5"><h2 className="mb-3 font-semibold">New organisation</h2><CreateOrgForm /></Card>
        <Card>
          <CardHeader title={`Organisations (${orgs.length})`} />
          <div className="mt-3"><Table head={['Name', 'Type', 'Users', 'Employees', 'Completed', 'Price / status']}>
            {orgs.map((o) => (
              <tr key={o.id}><Td className="font-medium">{o.name}<p className="font-mono text-xs text-slate-500">{o.id.slice(0, 8)}</p></Td><Td>{o.type}</Td><Td>{o._count.users}</Td><Td>{o._count.subjects}</Td><Td>{o.completedCases}</Td>
                <Td><OrgPricingForm id={o.id} price={o.pricePerCheckBdt} status={o.status} /></Td></tr>
            ))}
          </Table></div>
        </Card>
        <Card>
          <CardHeader title="Relyn staff (analysts & admins)" />
          <div className="p-5"><InviteForm staff roles={[['ANALYST', 'Analyst'], ['RELYN_ADMIN', 'Relyn admin']]} /></div>
          <Users users={staff} admin />
        </Card>
      </div>
    );
  }
  const users = await api<User[]>('/v1/users');
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader title={me.orgName ?? 'Organisation'} subtitle="Invite colleagues and remove access. Deactivated users are blocked on their next request." />
      <Card className="p-5"><h2 className="mb-3 font-semibold">Invite a user</h2><InviteForm roles={[['HR_OPERATOR', 'HR operator'], ['AUDITOR', 'Auditor (read-only)'], ['ORG_ADMIN', 'Org admin']]} /></Card>
      <Card><CardHeader title={`Users (${users.length})`} /><div className="mt-3"><Users users={users} /></div></Card>
    </div>
  );
}
