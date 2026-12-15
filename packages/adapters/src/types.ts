/**
 * Integration contracts (MVP build plan, "Integrations").
 * Every external service sits behind one of these interfaces with a mock, so
 * development never waits on a contract. Only the WORKER calls real providers;
 * no external call ever happens inside a web request.
 *
 * Every result carries `isMock` so a simulated result can never be presented
 * as an official one.
 */

export interface AdapterResult { provider: string; isMock: boolean }

// NID / KYC — licensed provider only. Store ONLY ref + match result.
export interface KycAdapter {
  verifyIdentity(input: { nid: string; dob: string; name: string }): Promise<AdapterResult & {
    match: boolean; score: number; ref: string; providerName?: string; providerNameBn?: string;
  }>;
}

export interface SmsAdapter {
  send(input: { to: string; templateId: string; vars: Record<string, string> }): Promise<AdapterResult & { messageId: string }>;
}

export interface EmailAdapter {
  send(input: { to: string; template: string; vars: Record<string, string>; attachments?: Array<{ name: string; storageKey: string }> }):
    Promise<AdapterResult & { messageId: string }>;
}

// AI document check — Relyn's existing model behind FastAPI (internal network only)
export interface AiExpectedRecord {
  name: string; level: string; issuer: string; roll?: string | null; registration?: string | null; year: number; result?: string | null;
}
/** What an AI model that reads the certificate concluded (AI_PROVIDER=ollama). */
export interface AiDecision {
  verdict: 'genuine' | 'forged' | 'unsure';
  confidence: number; // 0-100
  reason: string;
  extracted: Record<string, string>;
  fieldsMatch: boolean;
  ms: number;
}
export interface AiAdapter {
  analyse(input: { storageKey: string; fileUrl: string; expected?: AiExpectedRecord; image?: { bytes: Buffer; contentType: string } }): Promise<AdapterResult & {
    score: number; flags: string[]; modelVersion: string; quality: 'ok' | 'low'; decision?: AiDecision;
  }>;
}

export interface StorageAdapter {
  put(input: { key: string; body: Buffer; contentType: string }): Promise<{ sha256: string }>;
  /** Signed URLs expire in 5 minutes (build plan) */
  getSignedUrl(input: { key: string; method: 'GET' | 'PUT'; ttlSeconds?: number; contentType?: string }): Promise<string>;
  delete(key: string): Promise<void>;
}

export interface PdfAdapter {
  renderReport(input: { caseId: string; html: string }): Promise<{ pdfKey: string; sha256: string }>;
}

/** e-Apostille / board records: manual analyst step in the MVP. Do not scrape government sites. */
export interface IssuerLookupAdapter {
  issuerLookup(input: { issuerId: string; rollNo?: string; registrationNo?: string; passingYear: number }):
    Promise<AdapterResult & { status: 'manual_required' | 'found' | 'not_found'; ref?: string }>;
}

/** Bank transfer + manual reconciliation in the MVP; bKash/SSLCommerz in phase 2. */
export interface PaymentAdapter {
  recordManualPayment(input: { invoiceId: string; reference: string; amountBdt: number }): Promise<{ ok: true }>;
}
