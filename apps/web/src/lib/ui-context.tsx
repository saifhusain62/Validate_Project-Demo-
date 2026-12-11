'use client';
import { createContext, useContext, type ReactNode } from 'react';
import type { Role } from '@validate/shared';
import { dict, type DictKey, type Lang } from './i18n';

interface Ui { name: string; email: string; role: Role; orgName: string | null; lang: Lang; t: (k: DictKey) => string }
const Ctx = createContext<Ui | null>(null);

export function UiProvider({ value, children }: { value: Omit<Ui, 't'>; children: ReactNode }) {
  const t = (k: DictKey) => dict[value.lang][k] ?? dict.en[k];
  return <Ctx.Provider value={{ ...value, t }}>{children}</Ctx.Provider>;
}
export function useUi() {
  const u = useContext(Ctx);
  if (!u) throw new Error('useUi outside UiProvider');
  return u;
}
