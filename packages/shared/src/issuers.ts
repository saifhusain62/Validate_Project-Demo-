/** Fuzzy issuer matching (M2): "Dhaka Board" → "Board of Intermediate and Secondary Education, Dhaka". */
export interface IssuerLike { id: string; nameEn: string; aliases: string[] }
export type IssuerMatch =
  | { kind: 'matched'; issuerId: string; name: string; score: number }
  | { kind: 'suggestion'; issuerId: string; name: string; score: number }
  | { kind: 'unmatched' };

const STOP = new Set(['of', 'and', 'the', 'for', '&']);
const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9ঀ-৿\s]/g, ' ').replace(/\b(bise|board|education|secondary|intermediate|higher)\b/g, (m) => m).replace(/\s+/g, ' ').trim();
const tokens = (s: string) => norm(s).split(' ').filter((t) => t && !STOP.has(t));

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  const t = norm(s).replace(/\s/g, '');
  for (let i = 0; i < t.length - 1; i++) { const g = t.slice(i, i + 2); m.set(g, (m.get(g) ?? 0) + 1); }
  return m;
}
function dice(a: string, b: string): number {
  const A = bigrams(a), B = bigrams(b);
  let inter = 0, total = 0;
  for (const [g, n] of A) { inter += Math.min(n, B.get(g) ?? 0); total += n; }
  for (const n of B.values()) total += n;
  return total ? (2 * inter) / total : 0;
}
/** share of the input's tokens found in the candidate */
function tokenCover(input: string, cand: string): number {
  const ti = tokens(input), tc = new Set(tokens(cand));
  return ti.length ? ti.filter((t) => tc.has(t)).length / ti.length : 0;
}

export function matchIssuer(input: string, issuers: IssuerLike[]): IssuerMatch {
  const n = norm(input);
  if (!n) return { kind: 'unmatched' };
  let best: { issuer: IssuerLike; score: number } | null = null;
  for (const issuer of issuers) {
    for (const name of [issuer.nameEn, ...issuer.aliases]) {
      if (norm(name) === n) return { kind: 'matched', issuerId: issuer.id, name: issuer.nameEn, score: 1 };
      const score = Math.max(dice(n, name), tokenCover(n, name) * 0.95);
      if (!best || score > best.score) best = { issuer, score };
    }
  }
  if (best && best.score >= 0.9) return { kind: 'matched', issuerId: best.issuer.id, name: best.issuer.nameEn, score: best.score };
  if (best && best.score >= 0.5) return { kind: 'suggestion', issuerId: best.issuer.id, name: best.issuer.nameEn, score: best.score };
  return { kind: 'unmatched' };
}
