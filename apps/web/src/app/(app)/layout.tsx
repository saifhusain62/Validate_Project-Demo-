import { cookies } from 'next/headers';
import type { Role } from '@validate/shared';
import { requireSession } from '@/lib/server/session';
import { api } from '@/lib/server/api';
import { UiProvider } from '@/lib/ui-context';
import { Sidebar } from '@/components/sidebar';
import { Topbar } from '@/components/topbar';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSession();
  const me = await api<{ role: Role; orgId: string | null; orgName: string | null }>('/v1/me');
  const lang = (await cookies()).get('lang')?.value === 'bn' ? 'bn' : 'en';
  return (
    <UiProvider value={{ name: s.name, email: s.email, role: me.role, orgName: me.orgName, lang }}>
      <div className="flex min-h-screen">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar />
          <main className="flex-1 px-6 py-6 lg:px-8">{children}</main>
        </div>
      </div>
    </UiProvider>
  );
}
