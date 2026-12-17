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
    // Direct yes/no questions: a small vision model answers these far more reliably than "is it forged?"
    checklist: {
      type: 'object',
      properties: {
        official_seal_or_stamp_visible: { type: 'boolean' },
        handwritten_signature_visible: { type: 'boolean' },
        holder_name_in_same_font_as_other_lines: { type: 'boolean' },
        white_box_or_blurred_patch_over_any_text: { type: 'boolean' },
        any_text_tilted_pasted_or_misaligned: { type: 'boolean' },
        issued_by_school_board_or_university: { type: 'boolean' },
      },
      required: ['official_seal_or_stamp_visible', 'handwritten_signature_visible', 'holder_name_in_same_font_as_other_lines',
        'white_box_or_blurred_patch_over_any_text', 'any_text_tilted_pasted_or_misaligned', 'issued_by_school_board_or_university'],
    },
    tampering_signs: { type: 'array', items: { type: 'string' } },
    decision: { type: 'string', enum: ['genuine', 'forged', 'unsure'] },
    confidence: { type: 'integer', minimum: 0, maximum: 100 },
    reason: { type: 'string' },
  },
  required: ['image_readable', 'is_certificate', 'extracted', 'checklist', 'tampering_signs', 'decision', 'confidence', 'reason'],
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
      '2. Answer the checklist by looking closely at each part of the image:',
      '   - official_seal_or_stamp_visible: is there a round official seal or stamp printed on the paper?',
      '   - handwritten_signature_visible: is there a handwritten signature (above the signatory title)?',
      '   - holder_name_in_same_font_as_other_lines: compare the typeface of the holder name with the other certificate lines — same family (e.g. both serif)?',
      '   - white_box_or_blurred_patch_over_any_text: is any line sitting on a white/differently coloured box, or blurred compared with the rest?',
      '   - any_text_tilted_pasted_or_misaligned: is any line rotated, pasted on, or out of line with the others?',
      '   - issued_by_school_board_or_university: is the issuer an education board or university (not an online "life experience" provider)?',
      '3. List in tampering_signs ONLY problems you actually see (empty list if none).',
      '4. Decide: "genuine" if it looks like a real, unedited certificate; "forged" if you see clear editing or it is not a real certificate; "unsure" otherwise.',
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
      checklist?: Record<string, boolean>;
    };
    try { out = JSON.parse(body.message?.content ?? '{}'); } catch { throw new Error('AI model did not return JSON'); }

    const ex = Object.fromEntries(Object.entries(out.extracted ?? {}).map(([k, v]) => [k, String(v ?? '').slice(0, 200)]));
    // The model sometimes fills the list with "no"/"none" when it found nothing
    const signs = (out.tampering_signs ?? []).map((s) => String(s).trim().slice(0, 120))
      .filter((s) => s && !/^(no\b|none|n\/?a|nothing|not (found|detected|observed))/i.test(s) && !/\b(present|properly|consistent|correct(ly)?)\.?$/i.test(s)).slice(0, 8);
    const modelVerdict = (['genuine', 'forged', 'unsure'].includes(out.decision ?? '') ? out.decision : 'unsure') as AiDecision['verdict'];
    const confidence = Math.max(0, Math.min(100, Math.round(Number(out.confidence) || 0)));

    if (out.image_readable === false) {
      return { ...base, score: 0, flags: ['low_image_quality'], quality: 'low' as const, decision: { verdict: 'unsure' as const, confidence: 0, reason: 'Image not readable', extracted: ex, fieldsMatch: false, ms: Date.now() - started } };
    }
    let verdict: AiDecision['verdict'] = modelVerdict;
    let reason = String(out.reason ?? '').slice(0, 300);
    let conf = confidence;
    // Red flags from the yes/no checklist, combined in code (not left to the model's overall judgement)
    const cl = out.checklist ?? {};
    const red: string[] = [];
    if (cl.official_seal_or_stamp_visible === false) red.push('no official seal or stamp');
    if (cl.handwritten_signature_visible === false) red.push('no signature');
    if (cl.holder_name_in_same_font_as_other_lines === false) red.push('holder name in a different font');
    if (cl.white_box_or_blurred_patch_over_any_text === true) red.push('patched or blurred text');
    if (cl.any_text_tilted_pasted_or_misaligned === true) red.push('pasted or misaligned text');
    if (cl.issued_by_school_board_or_university === false) red.push('issuer is not a board or university');
    if (out.is_certificate === false) { verdict = 'forged'; conf = Math.max(conf, 90); reason = `Not a certificate. ${reason}`; }
    else if (red.length >= 2) { conf = Math.max(modelVerdict === 'forged' ? conf : 0, Math.min(95, 75 + 5 * red.length)); verdict = 'forged'; }
    else if (red.length === 1 && verdict !== 'forged') { verdict = 'unsure'; conf = Math.min(conf, 60); } // one red flag: a person looks
    if (red.length) reason = `Red flags: ${red.join(', ')}. ${reason}`;
    if (signs.length) reason = `${reason} Signs: ${signs.join('; ')}`;
    // fieldsMatch is decided by the worker, which compares `extracted` with the staff list
    const decision: AiDecision = { verdict, confidence: conf, reason, extracted: ex, fieldsMatch: true, ms: Date.now() - started };
    const flags = [`ai_verdict_${verdict}`, ...(signs.length || red.length ? ['ai_tampering_signs'] : []), ...red.map((r) => `ai_red_flag_${r.replace(/\W+/g, '_')}`)];
    const score = verdict === 'forged' ? Math.max(conf, 80) : verdict === 'genuine' ? Math.max(0, 100 - conf) : 70;
    return { ...base, score: Math.min(100, score), flags, quality: 'ok' as const, decision };
  }
}
