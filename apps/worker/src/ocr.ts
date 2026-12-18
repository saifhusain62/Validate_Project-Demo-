import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { log } from './context';

/**
 * Classic OCR (Tesseract, the engine Textemage uses) for NID cards, next to the vision model.
 *
 * Why both: Tesseract copies printed Bangla and digits letter by letter and never invents text, but it does not
 * understand the card. The vision model understands the card but can misread or make up Bangla letters.
 * The KYC check uses the OCR text as one more, independent reading of the card.
 *
 * Runs fully offline: tesseract.js (WebAssembly, Apache-2.0) with the Bangla + English models from
 * tesseract-ocr/tessdata_best stored in apps/worker/ocr-data.
 */

const here = dirname(__filename);
const workerRoot = join(here, '..');
const LANG_PATH = process.env.OCR_LANG_PATH ?? join(workerRoot, 'ocr-data');

// tesseract.js from the workspace install, or the copy shipped in apps/worker/vendor/ocr until `pnpm install` has run
interface TesseractLib { createWorker: (langs: string[], oem: number, opts: Record<string, unknown>) => Promise<TWorker>; OEM: { LSTM_ONLY: number } }
interface TWorker { recognize: (img: Buffer) => Promise<{ data: { text?: string } }>; terminate: () => Promise<unknown> }

function loadTesseract(): TesseractLib | null {
  const req = createRequire(__filename);
  for (const from of [() => req('tesseract.js'), () => createRequire(join(workerRoot, 'vendor', 'ocr', 'package.json'))('tesseract.js')]) {
    try { return from(); } catch { /* try the next */ }
  }
  return null;
}

let workerPromise: Promise<TWorker | null> | null = null;

/** One Tesseract worker for the process, created on first use (loading the Bangla model takes a second or two). */
function getWorker(): Promise<TWorker | null> {
  if (process.env.OCR_ENABLED === 'false') return Promise.resolve(null);
  workerPromise ??= (async () => {
    const t = loadTesseract();
    if (!t || !existsSync(join(LANG_PATH, 'ben.traineddata'))) { log({ ocr: 'unavailable', langPath: LANG_PATH, lib: !!t }); return null; }
    const w = await t.createWorker(['ben', 'eng'], t.OEM.LSTM_ONLY, { langPath: LANG_PATH, gzip: false, cacheMethod: 'none' });
    log({ ocr: 'ready' });
    return w;
  })().catch((e) => { log({ ocr: 'failed to start', error: (e as Error).message }); workerPromise = null; return null; });
  return workerPromise;
}

/** Text of one (pre-processed) image, or null when OCR is not available. */
export async function ocrText(image: Buffer): Promise<string | null> {
  const w = await getWorker();
  if (!w) return null;
  const r = await w.recognize(image);
  return r.data.text ?? '';
}

// ------------------------------------------------------------------ reading the fields out of the OCR text

const toAscii = (s: string) => s.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));
const lines = (t: string) => t.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);

export interface OcrFields { nid: string; nameEn: string; nameBn: string; address: string; text: string }

/** Pull NID number, names and address out of the OCR text of the front and back. Empty strings when not found. */
export function parseNidText(front: string, back: string): OcrFields {
  const text = `${front}\n${back}`;
  const all = lines(text);

  // NID: a 10, 13 or 17 digit number, preferring the one on the "ID NO" / "NID" line
  const candidates: Array<{ n: string; labelled: boolean }> = [];
  for (const l of all) {
    const a = toAscii(l);
    for (const m of a.matchAll(/\d[\d ]{8,20}\d/g)) {
      const n = m[0].replace(/ /g, '');
      if ([10, 13, 17].includes(n.length)) candidates.push({ n, labelled: /\b(id|nid|no)\b|নম্বর|পরিচয়/i.test(a.slice(0, m.index)) });
    }
  }
  const nidSet = [...new Set(candidates.map((c) => c.n))];
  const nid = candidates.find((c) => c.labelled)?.n ?? (nidSet.length === 1 ? nidSet[0]! : '');

  // Names: the text after "Name:" / "নাম:" (or the next line when the label stands alone)
  const after = (re: RegExp) => {
    const i = all.findIndex((l) => re.test(l));
    if (i < 0) return '';
    const rest = all[i]!.replace(re, '').replace(/^[\s:|.\-]+/, '').trim();
    return rest || (all[i + 1] ?? '');
  };
  const nameEn = after(/^.*?\bName\b\s*[:.]?/i).replace(/[^A-Za-z.\s-]/g, '').trim();
  const nameBn = after(/^.*?নাম\s*[:.]?/).replace(/[^\u0980-\u09ff\s.]/g, '').trim();

  // Address: from "ঠিকানা" / "Address" up to the next field on the back
  const backLines = lines(back || front);
  const start = backLines.findIndex((l) => /ঠিকানা|\baddress\b/i.test(l));
  let address = '';
  if (start >= 0) {
    const stop = /রক্তের|জন্মস্থান|blood|place of birth|date of issue|প্রদান|issue|মুদ্রণ|স্বাক্ষর|signature/i;
    const parts = [backLines[start]!.replace(/^.*?(ঠিকানা|address)\s*[:.]?/i, '')];
    for (const l of backLines.slice(start + 1, start + 5)) { if (stop.test(l)) break; parts.push(l); }
    address = parts.join(' ').replace(/\s+/g, ' ').replace(/^[\s:|]+|[\s,|]+$/g, '').trim();
  }
  return { nid, nameEn, nameBn, address, text: text.slice(0, 2000) };
}
