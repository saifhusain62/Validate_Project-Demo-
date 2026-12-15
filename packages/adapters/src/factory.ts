import { HttpAiAdapter } from './http-ai';
import { OllamaAiAdapter } from './ollama-ai';
import {
  InMemoryStorageAdapter, ManualIssuerLookupAdapter, ManualPaymentAdapter, MockAiAdapter,
  MockEmailAdapter, MockKycAdapter, MockPdfAdapter, MockSmsAdapter,
} from './mocks';
import type {
  AiAdapter, EmailAdapter, IssuerLookupAdapter, KycAdapter, PaymentAdapter, PdfAdapter, SmsAdapter, StorageAdapter,
} from './types';

export interface Adapters {
  kyc: KycAdapter; sms: SmsAdapter; email: EmailAdapter; ai: AiAdapter;
  storage: StorageAdapter; pdf: PdfAdapter; issuerLookup: IssuerLookupAdapter; payment: PaymentAdapter;
}

/**
 * Chooses implementations from env. Real KYC/SMS/email providers are added in
 * sprint 1 once chosen (open questions 2 and 5). In production a missing real
 * provider is a startup error — mocks are refused.
 */
export function createAdapters(env: NodeJS.ProcessEnv = process.env): Adapters {
  const prod = env.NODE_ENV === 'production';
  const want = (name: string) => (env[`${name}_PROVIDER`] ?? 'mock').toLowerCase();
  for (const n of ['KYC', 'SMS', 'EMAIL']) {
    if (prod && want(n) === 'mock') throw new Error(`${n}_PROVIDER=mock is not allowed in production`);
    if (want(n) !== 'mock') throw new Error(`${n} provider "${want(n)}" is not implemented yet`);
  }
  const aiProvider = (env.AI_PROVIDER ?? '').toLowerCase();
  const ai: AiAdapter = aiProvider === 'ollama'
    ? new OllamaAiAdapter((env.OLLAMA_URL ?? 'http://localhost:11434').replace(/\/$/, ''), env.OLLAMA_MODEL ?? 'qwen3-vl:4b')
    : env.AI_SERVICE_URL && env.AI_SERVICE_TOKEN ? new HttpAiAdapter(env.AI_SERVICE_URL, env.AI_SERVICE_TOKEN) : new MockAiAdapter();
  if (prod && ai instanceof MockAiAdapter) throw new Error('AI service must be configured in production');
  return {
    kyc: new MockKycAdapter(), sms: new MockSmsAdapter(), email: new MockEmailAdapter(), ai,
    storage: new InMemoryStorageAdapter(), // S3/MinIO adapter: sprint 1
    pdf: new MockPdfAdapter(), issuerLookup: new ManualIssuerLookupAdapter(), payment: new ManualPaymentAdapter(),
  };
}
