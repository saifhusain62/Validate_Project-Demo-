export type RiskBand = 'LOW' | 'REVIEW' | 'HIGH';
export interface RiskThresholds { review: number; high: number }

/**
 * Converts the AI risk score into a band for queue prioritisation.
 * IMPORTANT: a band is NOT a verdict. Even LOW-risk cases still need
 * analyst review + four-eyes approval before any outcome is recorded.
 */
export function riskBand(score: number, t: RiskThresholds = { review: 40, high: 70 }): RiskBand {
  if (score < 0 || score > 100) throw new RangeError('score must be 0..100');
  if (score >= t.high) return 'HIGH';
  if (score >= t.review) return 'REVIEW';
  return 'LOW';
}
