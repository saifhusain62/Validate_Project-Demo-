'use client';
import { createContext, useContext, useState, type ReactNode } from 'react';
import type { Role } from '@validate/shared';
import { dict, type DictKey, type Lang } from './i18n';

// Sprint 1 replaces this with the OIDC session (Keycloak, PKCE, httpOnly cookie, 30 min idle).
// Until then the UI runs on a demo user so the design can be reviewed.
interface Session { name: string; role: Role; lang: Lang; setLang: (l: Lang) => void; setRole: (r: Role) => void; t: (k: DictKey) => string }

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>('en');
  const [role, setRole] = useState<Role>('RELYN_ADMIN');
  const t = (k: DictKey) => dict[lang][k];
  return <Ctx.Provider value={{ name: 'Dr. Rahman Ahmed', role, lang, setLang, setRole, t }}>{children}</Ctx.Provider>;
}

export function useSession() {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
