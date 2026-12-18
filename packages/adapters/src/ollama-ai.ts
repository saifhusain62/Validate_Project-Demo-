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
        messages: [{ role: 'user', content: prompt, images: [bytes.toString('base64')] }, ...skipThinking(this.model)],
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

// ------------------------------------------------------------ NID card reading (new-customer KYC)

export interface NidReading {
  isIdCard: boolean; readable: boolean;
  nameEn: string; nameBn: string; nidNumber: string; dateOfBirth: string; fatherName: string; motherName: string;
  /** Address from the first read (both sides) and from a second, separate read of the back only. */
  address: string; addressBack: string;
  /** NID number from a second, separate read of the front only (null when not needed). */
  nidNumberRecheck: string | null;
  tamperingSigns: string[]; model: string; ms: number;
}

const str = { type: 'string' } as const;
const NID_SCHEMA = {
  type: 'object',
  properties: {
    is_id_card: { type: 'boolean' }, readable: { type: 'boolean' },
    name_en: str, name_bn: str, nid_number: str, date_of_birth: str, address: str,
    // No free-text "tampering" list: the 4B model rambles in it (300+ tokens, ~10 s) and the decision is made from the field match.
  },
  required: ['is_id_card', 'readable', 'name_en', 'name_bn', 'nid_number', 'address'],
  additionalProperties: false,
};
const ADDRESS_SCHEMA = { type: 'object', properties: { address: str }, required: ['address'], additionalProperties: false };
const NUMBER_SCHEMA = { type: 'object', properties: { nid_number: str }, required: ['nid_number'], additionalProperties: false };

export const NID_PROMPT_VERSION = 'nid-v3';

/**
 * qwen3-vl:4b is a "thinking" model and ignores think:false: it writes hundreds of tokens of reasoning before
 * the JSON (minutes on a laptop). Starting the answer with an empty think block makes it answer straight away.
 */
export function skipThinking(model: string) {
  return /qwen3/i.test(model) ? [{ role: 'assistant', content: '<think>\n\n</think>\n\n' }] : [];
}

const COPY_RULE = 'Copy text EXACTLY as printed, in the same script: Bangla stays Bangla (বাংলা), English stays English. Never translate, transliterate, guess or fill in. If you cannot read it clearly, return an empty string.';
export const NID_PROMPT = [
  'Image 1 is the FRONT and image 2 is the BACK of a Bangladeshi national ID (NID) card.',
  COPY_RULE,
  '- name_en: the holder name in English (the "Name:" line on the front)',
  '- name_bn: the holder name in Bangla (the "নাম:" line on the front)',
  '- nid_number: the ID NO / NID number, digits only',
  '- date_of_birth: as printed',
  '- address: the full address after "ঠিকানা:" on the back, exactly as printed',
  'is_id_card=false only if this is not an ID card at all.',
  'Answer with JSON only.',
].join('\n');
export const NID_ADDRESS_PROMPT = [
  'This is (the top part of) the BACK of a Bangladeshi national ID card. Find the line that starts with "ঠিকানা:" (Address).',
  COPY_RULE,
  'address: every word of that address, in order, exactly as printed (it can continue on the next line).',
  'Answer with JSON only.',
].join('\n');
export const NID_NUMBER_PROMPT = [
  'This is the FRONT of a Bangladeshi national ID card. Read the number after "ID NO" (or "NID No" / "জাতীয় পরিচয়পত্র নম্বর").',
  'Copy the digits one by one exactly as printed. If any digit is unclear, return an empty string.',
  'Answer with JSON only.',
].join('\n');

/** One chat call; also used by the dev nid-test endpoint to see the raw answer and timings. */
export async function nidChat(baseUrl: string, model: string, images: Buffer[], prompt: string, timeoutMs = 240_000, numPredict = 260, format: object = NID_SCHEMA) {
  const started = Date.now();
  const res = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model, stream: false, think: false, format, keep_alive: '30m',
      // Same num_ctx as the certificate check, so Ollama does not reload the model between the two; short reply.
      options: { temperature: 0, num_ctx: 8192, num_predict: numPredict },
      messages: [{ role: 'user', content: prompt, images: images.map((b) => b.toString('base64')) }, ...skipThinking(model)],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const b = (await res.json()) as { message?: { content?: string }; done_reason?: string; eval_count?: number; prompt_eval_count?: number; prompt_eval_duration?: number; eval_duration?: number; load_duration?: number };
  return {
    content: b.message?.content ?? '', doneReason: b.done_reason ?? '', evalCount: b.eval_count ?? 0, promptTokens: b.prompt_eval_count ?? 0,
    loadMs: Math.round((b.load_duration ?? 0) / 1e6), promptMs: Math.round((b.prompt_eval_duration ?? 0) / 1e6), genMs: Math.round((b.eval_duration ?? 0) / 1e6), ms: Date.now() - started,
  };
}

/** Parse the model's JSON; if the answer was cut off, keep the string/boolean fields that were complete. */
function parseFields(content: string, keys: string[]): Record<string, unknown> {
  try { return JSON.parse(content || '{}'); } catch {
    const field = (k: string) => content.match(new RegExp(`"${k}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*"|true|false)`))?.[1];
    const o = Object.fromEntries(keys.map((k) => [k, field(k)]).filter(([, v]) => v !== undefined).map(([k, v]) => [k, JSON.parse(v!)]));
    if (!Object.keys(o).length) throw new Error('AI model did not return JSON');
    return o;
  }
}
const clean = (v: unknown) => String(v ?? '').normalize('NFC').trim().slice(0, 400);
/** Bangla digits → ASCII digits, everything else dropped. */
export const digitsOnly = (v: unknown) => clean(v).replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6)).replace(/\D/g, '');

/**
 * Read a national ID card with the local vision model: one read of both sides, plus a separate read of the
 * back for the address, so a single misread cannot decide the result. Comparing is done by the caller.
 */
export async function readNidCard(baseUrl: string, model: string, images: Buffer[], timeoutMs = 240_000, addressImage?: Buffer): Promise<NidReading> {
  const started = Date.now();
  const [front, back] = images as [Buffer, Buffer];
  const main = await nidChat(baseUrl, model, [front, back], NID_PROMPT, timeoutMs);
  const o = parseFields(main.content, ['is_id_card', 'readable', 'name_en', 'name_bn', 'nid_number', 'date_of_birth', 'address']);
  // Second read: the address part of the back on its own (bigger text), when the caller has it
  const addr = await nidChat(baseUrl, model, [addressImage ?? back], NID_ADDRESS_PROMPT, timeoutMs, 200, ADDRESS_SCHEMA);
  const ab = parseFields(addr.content, ['address']);
  return {
    isIdCard: o.is_id_card !== false, readable: o.readable !== false,
    nameEn: clean(o.name_en), nameBn: clean(o.name_bn), nidNumber: digitsOnly(o.nid_number), dateOfBirth: clean(o.date_of_birth),
    fatherName: '', motherName: '', address: clean(o.address), addressBack: clean(ab.address), nidNumberRecheck: null,
    tamperingSigns: [], model, ms: Date.now() - started,
  };
}

/** Second, separate read of the NID number from the front only; used before calling a number mismatch fraud. */
export async function rereadNidNumber(baseUrl: string, model: string, front: Buffer, timeoutMs = 120_000): Promise<string> {
  const r = await nidChat(baseUrl, model, [front], NID_NUMBER_PROMPT, timeoutMs, 60, NUMBER_SCHEMA);
  return digitsOnly(parseFields(r.content, ['nid_number']).nid_number);
}
