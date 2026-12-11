/**
 * Name normalization for Bangla/English matching.
 * - removes honorifics (Md., Mohammad, Mst., Dr. …)
 * - collapses common transliteration variants (Mohammad/Muhammad/Mohammed → mohammad)
 * - Bangla text: NFC normalization, strips nukta/zero-width joiners
 */
const TITLES = /\b(md|mohd|mst|mrs|mr|ms|dr|engr|prof|sheikh|sk)\.?\s+/gi;
const VARIANTS: Array<[RegExp, string]> = [
  [/\b(muhammad|mohammed|mohamed|muhammed|mohammod)\b/g, 'mohammad'],
  [/\b(rahaman|rahmaan)\b/g, 'rahman'],
  [/\b(hossen|hussain|husain|hosain)\b/g, 'hossain'],
  [/\b(islaam)\b/g, 'islam'],
  [/\b(akter|aktar)\b/g, 'akhter'],
  [/\b(chowdhury|chaudhury|choudhury|chowdhuri)\b/g, 'chowdhury'],
];
const BN_TITLES = /^(মোঃ|মো:|মোহাম্মদ|মোসাঃ|মোছাঃ|ডাঃ|ডা:)\s*/u;

export function normalizeName(input: string): string {
  let s = input.normalize('NFC').replace(/[​-‍﻿]/g, '').trim();
  if (/[ঀ-৿]/u.test(s)) {
    return s.replace(BN_TITLES, '').replace(/[।,.]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  s = s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
  s = s.replace(/[^a-z\s.]/g, ' ').replace(TITLES, '').replace(/\./g, ' ');
  for (const [re, rep] of VARIANTS) s = s.replace(re, rep);
  return s.replace(/\s+/g, ' ').trim();
}

/** Token-set similarity (0..1), tolerant of word order and missing middle names. */
export function nameSimilarity(a: string, b: string): number {
  const ta = new Set(normalizeName(a).split(' ').filter(Boolean));
  const tb = new Set(normalizeName(b).split(' ').filter(Boolean));
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / Math.min(ta.size, tb.size) * (2 * inter / (ta.size + tb.size)) ** 0.5;
}
