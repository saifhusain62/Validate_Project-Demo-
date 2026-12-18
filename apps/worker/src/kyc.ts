import { aad, signFileKey, writeAudit } from '@validate/core';
import { parseNidText, ocrText, type OcrFields } from './ocr';
import { nidSide, readNidCard, rereadNidNumber, verifyAddressWords, type NidReading } from '@validate/adapters';
import { nameSimilarity } from '@validate/shared';
import { type Ctx, log } from './context';

const viewKey = (k: string) => k.replace(/original\.\w+$/, 'delivered.jpg');

/** Smallest photo the model can read reliably: on a smaller image the Bangla address is a few pixels tall. */
export const MIN_NID_PX = 800; // below this the photo is enlarged before reading (any size is accepted)

// Words that only say what kind of place follows; they carry no identity (English and Bangla).
const STOP = new Set([
  'road', 'rd', 'house', 'holding', 'no', 'post', 'office', 'po', 'ps', 'thana', 'upazila', 'district', 'zila', 'village', 'vill', 'gram', 'para', 'ward',
  'block', 'sector', 'lane', 'the', 'of', 'and', 'bangladesh', 'city', 'corporation', 'union', 'address',
  'ঠিকানা', 'গ্রাম', 'রাস্তা', 'বাসা', 'হোল্ডিং', 'ডাকঘর', 'পোস্ট', 'পোষ্ট', 'উপজেলা', 'থানা', 'জেলা', 'সিটি', 'কর্পোরেশন', 'ওয়ার্ড', 'ইউনিয়ন', 'পৌরসভা', 'বাংলাদেশ', 'মহল্লা', 'কোড',
]);
const BN = /[\u0980-\u09ff]/;
/** NFC, Bangla digits → ASCII, punctuation (incl. ।) → space, invisible joiners removed. */
export function normText(s: string) {
  return s.normalize('NFC').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6))
    .toLowerCase().replace(/[^a-z0-9\u0980-\u09ff\s]/g, ' ').replace(/\s+/g, ' ').trim();
}
const tokens = (s: string) => normText(s).split(' ').filter((t) => (BN.test(t) ? t.length >= 2 : t.length >= 3 || /^\d+$/.test(t)) && !STOP.has(t));

function levenshtein(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
}
/** Same word, allowing a small reading slip on long words (numbers must be exact). */
const sameWord = (w: string, h: string) => w === h || (!/^\d+$/.test(w) && ((w.length >= 4 && levenshtein(w, h) <= 1) || (w.length >= 8 && levenshtein(w, h) <= 2)));
const coverage = (from: string[], to: string[]) => (from.length ? from.filter((w) => to.some((h) => sameWord(w, h))).length / from.length : 0);

/**
 * How well the typed address and the card address agree, 0..1. Both directions count, so typing only the
 * district ("Sherpur") does not match a full address, and a card with extra words does not match a short one.
 */
export function addressScore(typed: string, onCard: string): number {
  const a = [...new Set(tokens(typed))], b = [...new Set(tokens(onCard))];
  if (!a.length || !b.length) return 0;
  const ab = coverage(a, b), ba = coverage(b, a);
  return ab + ba ? (2 * ab * ba) / (ab + ba) : 0;
}
/** A reading in another script than the card's (e.g. English for a Bangla address) is a translation or a guess, not a reading. */
const sameScript = (typed: string, read: string) => !read || (BN.test(typed) ? BN.test(read) : /[a-z]/i.test(read) || BN.test(read));

export type FieldState = 'match' | 'mismatch' | 'unsure';
export interface KycMatch {
  name: { typed: string; card: string; score: number; ok: boolean; state: FieldState };
  nid: { typed: string; card: string; ok: boolean; state: FieldState; reads: string[] };
  address: { typed: string; card: string; score: number; ok: boolean; state: FieldState; reads: string[] };
}

/** Character-level similarity 0..1 of two texts after normalising and dropping place-type words; absorbs small reading slips (৪/৮, missing vowel signs). */
export function textSimilarity(x: string, y: string): number {
  const a = tokens(x).join(' '), b = tokens(y).join(' ');
  if (!a || !b) return 0;
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

// Thresholds, set on sample cards read by qwen3-vl:4b (a clean Bangla address reads at 0.89-0.93,
// a different address in the same district at ~0.5, a different district at ~0.2).
export const PASS_TEXT = 0.9;    // reads almost exactly like what was typed
export const PASS_WORDS = 0.75;  // or: the words line up
export const FRAUD_TEXT = 0.6;   // clearly a different address / name
export const NAME_OK = 0.85;
export const WORDS_CONFIRM = 0.9; // share of typed address words the model must find on the card

/**
 * Field-by-field decision with three outcomes:
 *  - match: the card was read and says what was typed
 *  - mismatch: the card was read clearly (two separate reads agree) and says something clearly different → fraud
 *  - unsure: in between (small differences that may be a reading slip or a small real change) → a person checks
 * One shaky reading can never pass an application or call it fraud.
 */
export interface AddressCheck { ratio: number; decoyHit: boolean }

export function compareKyc(typed: { name: string; nid: string; address: string }, r: NidReading, wordCheck?: AddressCheck | null, ocr?: OcrFields | null) {
  // Name: English line, or the Bangla line when the accountant typed Bangla; read by the vision model and by OCR
  const bnName = BN.test(typed.name);
  const nameReads = [bnName ? r.nameBn : r.nameEn, bnName ? ocr?.nameBn : ocr?.nameEn].filter((x): x is string => !!x);
  const nameScored = nameReads.map((x) => {
    const words = nameSimilarity(typed.name, x), text = textSimilarity(typed.name, x);
    return { x, score: Math.max(words, text), state: (words >= NAME_OK || text >= PASS_TEXT ? 'match' : text < 0.75 && words < 0.5 ? 'mismatch' : 'unsure') as FieldState };
  });
  const nameBest = [...nameScored].sort((a, b) => b.score - a.score)[0];
  const nameCard = nameBest?.x ?? '';
  // match if any reading matches; mismatch only if every reading clearly differs
  const nameState: FieldState = !nameScored.length ? 'unsure'
    : nameScored.some((n) => n.state === 'match') ? 'match'
    : nameScored.every((n) => n.state === 'mismatch') ? 'mismatch' : 'unsure';
  const nameWords = nameBest?.score ?? 0, nameText = 0;

  // NID number: digits must be identical, on both separate reads. A mismatch counts only when both reads give the same other number.
  const nidReads = [r.nidNumber, r.nidNumberRecheck].filter((x): x is string => x !== null);
  const nidState: FieldState = !r.nidNumber ? 'unsure'
    : r.nidNumber === typed.nid && (r.nidNumberRecheck === null || r.nidNumberRecheck === typed.nid) ? 'match'
    : r.nidNumber !== typed.nid && r.nidNumberRecheck === r.nidNumber ? 'mismatch'
    : 'unsure';

  // Address: two separate reads (both sides together, and the back alone)
  // Address: the vision model's two reads and the OCR read of the back
  const reads = [r.address, r.addressBack, ocr?.address ?? ''].filter((x) => x && sameScript(typed.address, x));
  const scored = reads.map((x) => ({ x, words: addressScore(typed.address, x), text: textSimilarity(typed.address, x) }));
  const best = scored.reduce<(typeof scored)[number] | null>((m, c) => (!m || c.text > m.text ? c : m), null);
  // A mismatch needs two readings that agree, one of them the model's own read of the back alone (made without
  // the OCR text), so the OCR and a model read that followed the OCR cannot confirm each other on their own
  const indep = r.addressBack && sameScript(typed.address, r.addressBack) ? r.addressBack : '';
  const others = [r.address, ocr?.address ?? ''].filter((x) => x && sameScript(typed.address, x));
  const readsAgree = !!indep && others.some((y) => textSimilarity(indep, y) >= 0.75);
  // The word-by-word check (with decoys) can confirm an address the model could not copy perfectly; it is only
  // trusted when the model rejected every decoy and the copied text is at least roughly the same address.
  const wordsConfirm = !!wordCheck && !wordCheck.decoyHit && wordCheck.ratio >= WORDS_CONFIRM && (best?.text ?? 0) >= 0.6;
  const addrState: FieldState = !best ? 'unsure'
    : scored.some((c) => c.text >= PASS_TEXT || (c.words >= PASS_WORDS && c.text >= 0.8)) || wordsConfirm ? 'match'
    : readsAgree && scored.every((c) => c.text < FRAUD_TEXT) ? 'mismatch' : 'unsure';
  const addrScore = Math.round((best?.text ?? 0) * 100);

  const m: KycMatch = {
    name: { typed: typed.name, card: nameCard, score: Math.round(Math.max(nameWords, nameText) * 100), ok: nameState === 'match', state: nameState },
    nid: { typed: typed.nid, card: r.nidNumber, ok: nidState === 'match', state: nidState, reads: nidReads },
    address: { typed: typed.address, card: best?.x ?? r.address, score: addrScore, ok: addrState === 'match', state: addrState, reads: [r.address, r.addressBack] },
  };
  const label = { name: 'name', nid: 'NID number', address: 'address' } as const;
  const states = [['name', nameState], ['nid', nidState], ['address', addrState]] as const;
  const bad = states.filter(([, st]) => st === 'mismatch').map(([k]) => k);
  const unsure = states.filter(([, st]) => st === 'unsure').map(([k]) => label[k]);
  let status: 'passed' | 'fraud' | 'unreadable';
  let reason: string;
  if (!r.isIdCard) { status = 'fraud'; reason = 'The uploaded images are not a national ID card.'; }
  else if (bad.length) {
    status = 'fraud';
    const why = bad.map((k) => k === 'name' ? `name (typed "${m.name.typed}", card "${m.name.card}")`
      : k === 'nid' ? `NID number (typed ${m.nid.typed}, card ${m.nid.card} — confirmed by two separate readings)`
      : `address (card: "${m.address.card}" — confirmed by two separate readings, ${addrScore}% similar)`);
    reason = `Does not match the NID card: ${why.join('; ')}.`;
  } else if (unsure.length) {
    status = 'unreadable';
    reason = `Needs a manual check: the ${unsure.join(', ')} on the card could not be confirmed automatically (small differences or unclear text). Compare with the NID image yourself and confirm, or upload sharper photos.`;
  } else { status = 'passed'; reason = 'Name, NID number and address match the NID card.'; }
  return { status, reason, match: m };
}

/** Width and height of a JPEG from its header (the file API always serves JPEG). */
export function jpegSize(b: Buffer): { w: number; h: number } | null {
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1]!;
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return null;
}

/** Worker job: read the NID card images and compare them with what the accountant typed. */
export async function kycCheck(ctx: Ctx, kycId: string) {
  const a = await ctx.db((tx) => tx.kycApplication.findUnique({ where: { id: kycId } }));
  if (!a || a.deletedAt || a.status !== 'checking' || !a.nidFrontKey || !a.nidBackKey) return;
  const base = (process.env.OLLAMA_URL ?? 'http://localhost:11434').replace(/\/$/, '');
  const model = process.env.OLLAMA_MODEL ?? 'qwen3-vl:4b';
  const max = Number(process.env.KYC_IMAGE_MAX_PX ?? 1280) || 1280;
  const get = async (k: string, q: string) => {
    const res = await fetch(`${ctx.cfg.apiPublicUrl}/v1/files/${signFileKey(ctx.cfg.fileUrlSecret, viewKey(k))}?${q}`, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Could not read the NID image (HTTP ${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  };
  // One picture with both sides (same key twice), or two pictures in any order.
  // up=1: small photos (screenshots) are enlarged and sharpened first; top=60: the address part on its own.
  const keys = a.nidFrontKey === a.nidBackKey ? [a.nidFrontKey] : [a.nidFrontKey, a.nidBackKey];
  let images = await Promise.all(keys.map((k) => get(k, `max=${max}&up=1`)));
  let tops = keys.length > 1 ? await Promise.all(keys.map((k) => get(k, `max=${max}&top=60&up=1`))) : undefined;
  const typed = { name: a.fullName, nid: ctx.crypto.decrypt(a.nidEnc, aad.kycNid(a.orgId)), address: a.address };

  // Two pictures in any order: find the front (face photo, no address) before reading anything
  let swapped = false, knownOrder = false;
  if (images.length === 2) {
    const [s0, s1] = (await Promise.all(images.map((img) => nidSide(base, model, img)))) as [Awaited<ReturnType<typeof nidSide>>, Awaited<ReturnType<typeof nidSide>>];
    const frontScore = (x: typeof s0) => (x.portrait ? 2 : 0) - (x.address ? 1 : 0) - (x.barcode ? 1 : 0);
    if (frontScore(s0) !== frontScore(s1)) { knownOrder = true; swapped = frontScore(s1) > frontScore(s0); }
    if (swapped) { images = [images[1]!, images[0]!]; tops = tops && [tops[1]!, tops[0]!]; }
  }
  // OCR (Tesseract) on clean black-and-white copies, in the same front/back order
  const ocrImgs = await Promise.all(keys.map((k) => get(k, 'ocr=1')));
  if (swapped) ocrImgs.reverse();
  // 1) OCR first: its text goes to the vision model as a starting point, so the model does not have to
  //    copy Bangla letter by letter from pixels (where it makes mistakes)
  const t0 = Date.now();
  let ocrTexts = await Promise.all(ocrImgs.map((b) => ocrText(b).catch((e) => { log({ ocr: 'error', error: (e as Error).message }); return null; })));
  const ocrMs = Date.now() - t0;
  // 2) the vision model reads the card, with the OCR text alongside
  const reading = await readNidCard(base, model, images, 240_000, tops, knownOrder, ocrTexts.every((t) => t !== null) ? (ocrTexts as string[]) : undefined);
  if (!knownOrder && reading.frontIndex === 1) swapped = true;
  const front = images[reading.frontIndex]!, back = images[images.length > 1 ? 1 - reading.frontIndex : 0]!;
  if (!knownOrder && reading.frontIndex === 1) ocrTexts = [...ocrTexts].reverse();
  // 3) the OCR text on its own, as a separate reading
  const ocr = ocrTexts[0] === null ? null : parseNidText(ocrTexts[0] ?? '', ocrTexts[1] ?? ocrTexts[0] ?? '');

  // NID number: read again from the front alone; if the two reads differ, a third read decides (2 of 3)
  // NID number: OCR and the vision model vote; when they do not agree the model reads the front again (up to twice).
  // The number with 2 votes wins; no winner means "not read clearly".
  const reads = [ocr?.nid ?? '', reading.nidNumber];
  const winner = () => reads.find((x, i) => x && reads.findIndex((y, j) => j !== i && y === x) >= 0);
  if (!winner()) reads.push(await rereadNidNumber(base, model, front));
  if (!winner()) reads.push(await rereadNidNumber(base, model, front));
  const majority = winner();
  if (majority) { reading.nidNumber = majority; reading.nidNumberRecheck = majority; } else reading.nidNumberRecheck = reads[1]!;

  let result = compareKyc(typed, reading, null, ocr);
  // Address not confirmed by copying: ask word by word (with decoy place names) before handing it to a person
  let wordCheck: AddressCheck | null = null;
  if (result.match.address.state === 'unsure' && (reading.address || reading.addressBack)) {
    const words = [...new Set(tokens(typed.address))].slice(0, 12);
    const decoys = pickDecoys(typed.address, [reading.address, reading.addressBack, ocr?.address ?? ''].join(' '));
    const v = words.length >= 2 ? await verifyAddressWords(base, model, back, words, decoys).catch(() => null) : null;
    if (v) {
      wordCheck = { ratio: words.filter((w) => v.present[w]).length / words.length, decoyHit: v.decoyHit };
      result = compareKyc(typed, reading, wordCheck, ocr);
      // Tell the person checking by hand which typed words the model could not find on the card
      const missing = words.filter((w) => !v.present[w]);
      if (result.match.address.state === 'unsure' && missing.length && !v.decoyHit) result.reason += ` Check these words of the address on the card: ${missing.join(', ')}.`;
    }
  }
  const { status, reason, match } = result;
  await ctx.db(async (tx) => {
    await tx.kycApplication.update({ where: { id: kycId }, data: {
      status, aiReason: reason, aiModel: model, checkedAt: new Date(), matchResult: { ...match, wordCheck } as object,
      // keep front/back the right way round for the screens
      ...(keys.length > 1 && swapped ? { nidFrontKey: a.nidBackKey, nidBackKey: a.nidFrontKey } : {}),
      extracted: { nameEn: reading.nameEn, nameBn: reading.nameBn, nidNumber: reading.nidNumber, dateOfBirth: reading.dateOfBirth, fatherName: '', motherName: '', address: reading.address, addressBack: reading.addressBack, nidReads: reads, ocr: ocr && { nid: ocr.nid, nameEn: ocr.nameEn, nameBn: ocr.nameBn, address: ocr.address }, tamperingSigns: [] },
    } });
    await writeAudit(tx, { orgId: a.orgId, actorType: 'system', actorId: null, action: `kyc.check_${status}`, entityType: 'kyc_application', entityId: kycId, after: { status, name: match.name.state, nid: match.nid.state, address: match.address.state, wordCheck, ocr: !!ocr, ocrMs, ms: reading.ms } });
  });
  log({ job: 'kyc-check', kycId, status, ms: reading.ms });
}

// Real district names used as decoys in the word-by-word address check
const DECOYS_BN = ['রাজশাহী', 'সিলেট', 'বরিশাল', 'রংপুর', 'খুলনা', 'ময়মনসিংহ', 'নোয়াখালী', 'দিনাজপুর', 'পটুয়াখালী', 'সাতক্ষীরা', 'গাইবান্ধা', 'চাঁদপুর', 'নেত্রকোনা', 'বগুড়া'];
const DECOYS_EN = ['Rajshahi', 'Sylhet', 'Barishal', 'Rangpur', 'Khulna', 'Mymensingh', 'Noakhali', 'Dinajpur', 'Patuakhali', 'Satkhira', 'Gaibandha', 'Chandpur', 'Netrokona', 'Bogura'];
/** Two decoy words that are not (and do not look like) any word typed or read. */
export function pickDecoys(typed: string, read: string): string[] {
  const seen = [...tokens(typed), ...tokens(read)];
  const pool = (BN.test(typed) ? DECOYS_BN : DECOYS_EN).filter((d) => { const t = normText(d); return !seen.some((w) => w === t || levenshtein(w, t) <= 2); });
  const start = (typed.length * 7) % Math.max(1, pool.length);
  return [pool[start % pool.length]!, pool[(start + 5) % pool.length]!].filter((x, i, arr) => x && arr.indexOf(x) === i);
}

/** After the last retry: tell the accountant instead of leaving it "checking". */
export async function kycGaveUp(ctx: Ctx, kycId: string, message: string) {
  await ctx.db((tx) => tx.kycApplication.updateMany({ where: { id: kycId, status: 'checking' }, data: { status: 'unreadable', aiReason: `The NID check failed: ${message.slice(0, 300)}. Try again.`, checkedAt: new Date() } }));
}
