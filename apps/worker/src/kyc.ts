import { Prisma } from '@validate/database';
import { aad, signFileKey, writeAudit } from '@validate/core';
import { readNidCard, rereadNidNumber, type NidReading } from '@validate/adapters';
import { nameSimilarity } from '@validate/shared';
import { type Ctx, log } from './context';

const viewKey = (k: string) => k.replace(/original\.\w+$/, 'delivered.jpg');

/** Smallest photo the model can read reliably: on a smaller image the Bangla address is a few pixels tall. */
export const MIN_NID_PX = 800;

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

/**
 * Field-by-field decision with three outcomes:
 *  - match: the card was read and says what was typed
 *  - mismatch: the card was read clearly (two separate reads agree) and says something clearly different → fraud
 *  - unsure: in between (small differences that may be a reading slip or a small real change) → a person checks
 * One shaky reading can never pass an application or call it fraud.
 */
export function compareKyc(typed: { name: string; nid: string; address: string }, r: NidReading) {
  // Name: English line, or the Bangla line when the accountant typed Bangla
  const bnName = BN.test(typed.name);
  const nameCard = bnName ? r.nameBn : r.nameEn;
  const nameWords = nameCard ? nameSimilarity(typed.name, nameCard) : 0;
  const nameText = nameCard ? textSimilarity(typed.name, nameCard) : 0;
  const nameState: FieldState = !nameCard ? 'unsure'
    : nameWords >= NAME_OK || nameText >= PASS_TEXT ? 'match'
    : nameText < 0.75 && nameWords < 0.5 ? 'mismatch' : 'unsure';

  // NID number: digits must be identical, on both separate reads. A mismatch counts only when both reads give the same other number.
  const nidReads = [r.nidNumber, r.nidNumberRecheck].filter((x): x is string => x !== null);
  const nidState: FieldState = !r.nidNumber ? 'unsure'
    : r.nidNumber === typed.nid && (r.nidNumberRecheck === null || r.nidNumberRecheck === typed.nid) ? 'match'
    : r.nidNumber !== typed.nid && r.nidNumberRecheck === r.nidNumber ? 'mismatch'
    : 'unsure';

  // Address: two separate reads (both sides together, and the back alone)
  const reads = [r.address, r.addressBack].filter((x) => x && sameScript(typed.address, x));
  const scored = reads.map((x) => ({ x, words: addressScore(typed.address, x), text: textSimilarity(typed.address, x) }));
  const best = scored.reduce<(typeof scored)[number] | null>((m, c) => (!m || c.text > m.text ? c : m), null);
  const readsAgree = reads.length === 2 && textSimilarity(reads[0]!, reads[1]!) >= 0.75;
  const addrState: FieldState = !best ? 'unsure'
    : scored.some((c) => c.text >= PASS_TEXT || (c.words >= PASS_WORDS && c.text >= 0.8)) ? 'match'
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
      : k === 'nid' ? `NID number (typed ${m.nid.typed}, card ${m.nid.card} — read twice)`
      : `address (card: "${m.address.card}" — read twice, ${addrScore}% similar)`);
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
  if (!a || a.status !== 'checking' || !a.nidFrontKey || !a.nidBackKey) return;
  const base = (process.env.OLLAMA_URL ?? 'http://localhost:11434').replace(/\/$/, '');
  const model = process.env.OLLAMA_MODEL ?? 'qwen3-vl:4b';
  const max = Number(process.env.KYC_IMAGE_MAX_PX ?? 1280) || 1280;
  const get = async (k: string, q: string) => {
    const res = await fetch(`${ctx.cfg.apiPublicUrl}/v1/files/${signFileKey(ctx.cfg.fileUrlSecret, viewKey(k))}?${q}`, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Could not read the NID image (HTTP ${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  };
  // front, back, and the top 60% of the back (where the address is) for the separate address read
  const [front, back, backTop] = await Promise.all([get(a.nidFrontKey, `max=${max}`), get(a.nidBackKey, `max=${max}`), get(a.nidBackKey, `max=${max}&top=60`)]);
  const images = [front, back];
  const typed = { name: a.fullName, nid: ctx.crypto.decrypt(a.nidEnc, aad.kycNid(a.orgId)), address: a.address };

  // Too small to read safely → ask for better photos instead of guessing
  const small = images.map((b, i) => ({ side: i ? 'back' : 'front', s: jpegSize(b) })).filter(({ s }) => s && Math.max(s.w, s.h) < MIN_NID_PX);
  if (small.length) {
    const reason = `The NID photo is too small to read safely (${small.map(({ side, s }) => `${side} ${s!.w}×${s!.h} px`).join(', ')}). Upload clear photos of both sides, at least ${MIN_NID_PX} px wide.`;
    await ctx.db(async (tx) => {
      await tx.kycApplication.update({ where: { id: kycId }, data: { status: 'unreadable', aiReason: reason, checkedAt: new Date(), matchResult: Prisma.DbNull, extracted: Prisma.DbNull } });
      await writeAudit(tx, { orgId: a.orgId, actorType: 'system', actorId: null, action: 'kyc.check_unreadable', entityType: 'kyc_application', entityId: kycId, after: { status: 'unreadable', tooSmall: true } });
    });
    log({ job: 'kyc-check', kycId, status: 'unreadable', tooSmall: true });
    return;
  }

  const reading = await readNidCard(base, model, images, 240_000, backTop);
  // Before calling a number mismatch fraud (or trusting a match), read the number again from the front alone
  reading.nidNumberRecheck = await rereadNidNumber(base, model, images[0]!);
  const { status, reason, match } = compareKyc(typed, reading);
  await ctx.db(async (tx) => {
    await tx.kycApplication.update({ where: { id: kycId }, data: {
      status, aiReason: reason, aiModel: model, checkedAt: new Date(), matchResult: match as object,
      extracted: { nameEn: reading.nameEn, nameBn: reading.nameBn, nidNumber: reading.nidNumber, dateOfBirth: reading.dateOfBirth, fatherName: '', motherName: '', address: reading.address, addressBack: reading.addressBack, nidNumberRecheck: reading.nidNumberRecheck, tamperingSigns: [] },
    } });
    await writeAudit(tx, { orgId: a.orgId, actorType: 'system', actorId: null, action: `kyc.check_${status}`, entityType: 'kyc_application', entityId: kycId, after: { status, name: match.name.state, nid: match.nid.state, address: match.address.state, ms: reading.ms } });
  });
  log({ job: 'kyc-check', kycId, status, ms: reading.ms });
}

/** After the last retry: tell the accountant instead of leaving it "checking". */
export async function kycGaveUp(ctx: Ctx, kycId: string, message: string) {
  await ctx.db((tx) => tx.kycApplication.updateMany({ where: { id: kycId, status: 'checking' }, data: { status: 'unreadable', aiReason: `The NID check failed: ${message.slice(0, 300)}. Try again.`, checkedAt: new Date() } }));
}
