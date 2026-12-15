import type { AiAdapter, AiDecision, AiExpectedRecord } from './types';

const SCHEMA = {
  type: 'object',
  properties: {
    image_readable: { type: 'boolean' },
    is_certificate: { type: 'boolean' },
    extracted: {
      type: 'object',
      properties: {
        name: { type: 'string' }, issuer: { type: 'string' }, level: { type: 'string' },
        roll: { type: 'string' }, registration: { type: 'string' }, year: { type: 'string' }, result: { type: 'string' },
      },
      required: ['name', 'issuer', 'year'],
    },
    tampering_signs: { type: 'array', items: { type: 'string' } },
    decision: { type: 'string', enum: ['genuine', 'forged', 'unsure'] },
    confidence: { type: 'integer', minimum: 0, maximum: 100 },
    reason: { type: 'string' },
  },
  required: ['image_readable', 'is_certificate', 'extracted', 'tampering_signs', 'decision', 'confidence', 'reason'],
};


/**
 * Local vision model through Ollama (e.g. qwen3-vl:4b). The model reads the certificate,
 * the worker then compares what it read with the staff-list record in code. The image never leaves this machine.
 */
export class OllamaAiAdapter implements AiAdapter {
  constructor(private readonly baseUrl: string, private readonly model: string, private readonly timeoutMs = 240_000) {}

  async analyse(input: { storageKey: string; fileUrl: string; expected?: AiExpectedRecord; image?: { bytes: Buffer; contentType: string } }) {
    const started = Date.now();
    let type: string; let bytes: Buffer;
    if (input.image) ({ contentType: type, bytes } = input.image);
    else {
      const file = await fetch(input.fileUrl, { signal: AbortSignal.timeout(30_000) });
      if (!file.ok) throw new Error(`Could not read the document for the AI check (HTTP ${file.status})`);
      type = file.headers.get('content-type') ?? '';
      bytes = Buffer.from(await file.arrayBuffer());
    }
    const base = { provider: `ollama:${this.model}`, isMock: false, modelVersion: this.model };

    if (!/^image\//.test(type)) {
      // The vision model needs a picture; PDFs go to an analyst.
      const decision: AiDecision = { verdict: 'unsure' as const, confidence: 0, reason: 'The AI model reads images only; this document is a PDF.', extracted: {}, fieldsMatch: false, ms: Date.now() - started };
      return { ...base, score: 70, flags: ['ai_pdf_not_read'], quality: 'ok' as const, decision };
    }

    const e = input.expected;
    const prompt = [
      'You check Bangladeshi education certificates for a bank. Look carefully at the certificate image.',
      '1. Copy what is printed: holder name, issuing board/university, exam level, roll, registration, passing year, result/GPA. Use "" when a field is not printed.',
      '2. Look for signs of editing: mismatched fonts, misaligned or pasted text, blurred patches around names or numbers, missing seal or signature, wrong layout for the issuer.',
      '3. Decide: "genuine" if it looks like a real, unedited certificate; "forged" if you see clear editing or it is not a real certificate; "unsure" otherwise.',
      '   Give confidence 0-100 and a one-sentence reason.',
      e ? `For reference, the bank's record says: name "${e.name}", ${e.level} from "${e.issuer}", roll "${e.roll ?? ''}", registration "${e.registration ?? ''}", year ${e.year}, result "${e.result ?? ''}". Copy what the image shows, even if it differs.` : '',
      'Answer with JSON only.',
    ].join('\n');

    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: this.model, stream: false, think: false, format: SCHEMA, keep_alive: '30m',
        options: { temperature: 0, num_ctx: 8192 },
        messages: [{ role: 'user', content: prompt, images: [bytes.toString('base64')] }],
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const body = (await res.json()) as { message?: { content?: string } };
    let out: {
      image_readable?: boolean; is_certificate?: boolean; extracted?: Record<string, string>;
      tampering_signs?: string[]; decision?: string; confidence?: number; reason?: string;
    };
    try { out = JSON.parse(body.message?.content ?? '{}'); } catch { throw new Error('AI model did not return JSON'); }

    const ex = Object.fromEntries(Object.entries(out.extracted ?? {}).map(([k, v]) => [k, String(v ?? '').slice(0, 200)]));
    const signs = (out.tampering_signs ?? []).map((s) => String(s).slice(0, 120)).slice(0, 8);
    const modelVerdict = (['genuine', 'forged', 'unsure'].includes(out.decision ?? '') ? out.decision : 'unsure') as AiDecision['verdict'];
    const confidence = Math.max(0, Math.min(100, Math.round(Number(out.confidence) || 0)));

    if (out.image_readable === false) {
      return { ...base, score: 0, flags: ['low_image_quality'], quality: 'low' as const, decision: { verdict: 'unsure' as const, confidence: 0, reason: 'Image not readable', extracted: ex, fieldsMatch: false, ms: Date.now() - started } };
    }
    let verdict: AiDecision['verdict'] = modelVerdict;
    let reason = String(out.reason ?? '').slice(0, 300);
    if (out.is_certificate === false) { verdict = 'forged'; reason = `Not a certificate. ${reason}`; }
    if (signs.length) reason = `${reason} Signs: ${signs.join('; ')}`;
    // fieldsMatch is decided by the worker, which compares `extracted` with the staff list
    const decision: AiDecision = { verdict, confidence, reason, extracted: ex, fieldsMatch: true, ms: Date.now() - started };
    const flags = [`ai_verdict_${verdict}`, ...(signs.length ? ['ai_tampering_signs'] : [])];
    const score = verdict === 'forged' ? Math.max(confidence, 80) : verdict === 'genuine' ? Math.max(0, 100 - confidence) : 70;
    return { ...base, score: Math.min(100, score), flags, quality: 'ok' as const, decision };
  }
}
