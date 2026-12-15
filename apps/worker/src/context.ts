import type { PrismaClient, Prisma } from '@validate/database';
import { createPrismaClient, withRelynContext } from '@validate/database';
import { createAdapters, scannerFromEnv, storageFromEnv, type Adapters, type MalwareScanner, type ObjectStorage } from '@validate/adapters';
import { FieldCrypto, fieldCryptoFromEnv, JobProducer, redisConnection, requireEnv } from '@validate/core';

export interface Ctx {
  prisma: PrismaClient;
  adapters: Adapters;
  storage: ObjectStorage;
  scanner: MalwareScanner;
  crypto: FieldCrypto;
  jobs: JobProducer;
  cfg: {
    consentLinkSecret: string; fileUrlSecret: string; webUrl: string; apiPublicUrl: string; aiFileBaseUrl: string;
    /** assist = AI only routes cases (default); auto = a confident AI decides the outcome itself */
    aiDecisionMode: 'assist' | 'auto'; aiAutoMinConfidence: number;
  };
  /** All worker DB access is cross-tenant system work (Relyn context), always audited as actor "system". */
  db<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T>;
}

export function createContext(): Ctx {
  const prisma = createPrismaClient();
  const apiPublicUrl = (process.env.API_PUBLIC_URL ?? 'http://localhost:4000').replace(/\/$/, '');
  return {
    prisma,
    adapters: createAdapters(),
    storage: storageFromEnv(),
    scanner: scannerFromEnv(),
    crypto: fieldCryptoFromEnv(),
    jobs: new JobProducer(redisConnection()),
    cfg: {
      consentLinkSecret: requireEnv('CONSENT_LINK_SECRET'),
      fileUrlSecret: requireEnv('FILE_URL_SECRET'),
      webUrl: (process.env.PUBLIC_WEB_URL ?? 'http://localhost:3000').replace(/\/$/, ''),
      apiPublicUrl,
      // The AI service fetches files over the internal network
      aiFileBaseUrl: (process.env.AI_FILE_BASE_URL ?? apiPublicUrl).replace(/\/$/, ''),
      aiDecisionMode: process.env.AI_DECISION_MODE === 'auto' ? 'auto' : 'assist',
      aiAutoMinConfidence: Math.min(100, Math.max(50, Number(process.env.AI_AUTO_MIN_CONFIDENCE ?? 80) || 80)),
    },
    db: (fn) => withRelynContext(prisma, fn),
  };
}

export const SYSTEM = { kind: 'system' as const };
export const log = (o: Record<string, unknown>) => console.log(JSON.stringify({ t: new Date().toISOString(), ...o })); // ids only, never personal data
