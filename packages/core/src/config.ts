import type { Cents } from './types.js';

/**
 * Corporate constitution parameters ("constitution as code").
 * Changing any value here is a governance change and must go through review (see CODEOWNERS).
 */
export const CONSTITUTION = {
  /** Company rule: every project carries a 40 % GROSS margin, i.e. (funding - cost) / funding >= 0.40. */
  grossMarginRate: 0.4,
  /** Minimum contingency as a share of construction + equipment cost. */
  minContingencyRate: 0.05,
  /** Commercial projects must budget marketing of at least this share of total cost. */
  minMarketingRateCommercial: 0.03,
  voting: {
    /** Share of eligible weight that must take part (yes + no + abstain). */
    quorum: 0.3,
    /** yes / (yes + no) must be strictly greater than this. */
    approvalThreshold: 0.5,
    durationHours: 72,
  },
  /** Transactions at or above this value require enhanced KYC. */
  highValueThreshold: 100_000_00 satisfies Cents,
  /** A treasurer alone may release at most this per milestone; above it the releaser must also sit on the board. */
  treasurerReleaseLimit: 250_000_00 satisfies Cents,
  /** Minimum share of renewable energy for new installations. */
  minRenewableShare: 0.2,
  /** Occupancy above which at least two independent fire exits are required. */
  twoExitOccupancy: 50,
  /**
   * Example only: jurisdictions blocked for participation. Legal/compliance owns the real list
   * (sanctions regimes change); this prototype list must not be used in production.
   */
  blockedJurisdictions: ['KP', 'IR', 'SY', 'CU'] as readonly string[],
} as const;

export function hoursToMs(h: number): number {
  return h * 60 * 60 * 1000;
}
