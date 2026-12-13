import { CONSTITUTION } from '../config.js';
import type { Cents, CostBreakdown } from '../types.js';

export function totalCost(c: CostBreakdown): Cents {
  return c.construction + c.equipment + c.marketing + c.management + c.contingency + c.other;
}

/**
 * Minimum funding so that the company's gross margin is at least `marginRate`:
 *   (F - C) / F >= m   <=>   F >= C / (1 - m)
 * With m = 0.40 a cost of 160 000 € needs 266 666.67 € (not 224 000 € — that would be a 40 % markup,
 * which is only a 28.6 % margin). Rounded UP to the cent so the rule always holds.
 */
export function requiredFundingForMargin(
  cost: Cents,
  marginRate: number = CONSTITUTION.grossMarginRate,
): Cents {
  if (!Number.isInteger(cost) || cost < 0) throw new RangeError('cost must be integer cents >= 0');
  if (marginRate < 0 || marginRate >= 1) throw new RangeError('marginRate must be in [0, 1)');
  // Work in integer basis points to avoid floating-point drift.
  const bps = Math.round(marginRate * 10_000);
  return Math.ceil((cost * 10_000) / (10_000 - bps));
}

/** The common mistake: cost × (1 + rate). Shown side by side in the UI to explain the difference. */
export function fundingWithMarkup(
  cost: Cents,
  markupRate: number = CONSTITUTION.grossMarginRate,
): Cents {
  return Math.ceil(cost * (1 + markupRate));
}

export function grossMargin(funding: Cents, cost: Cents): number {
  if (funding <= 0) return 0;
  return (funding - cost) / funding;
}

export interface FundingPlan {
  cost: Cents;
  requiredFunding: Cents;
  requestedFunding: Cents;
  companyMargin: Cents;
  effectiveMargin: number;
  markupAlternative: Cents;
  meetsMarginRule: boolean;
}

export function fundingPlan(costs: CostBreakdown, requestedFunding: Cents): FundingPlan {
  const cost = totalCost(costs);
  const requiredFunding = requiredFundingForMargin(cost);
  return {
    cost,
    requiredFunding,
    requestedFunding,
    companyMargin: requestedFunding - cost,
    effectiveMargin: grossMargin(requestedFunding, cost),
    markupAlternative: fundingWithMarkup(cost),
    meetsMarginRule: requestedFunding >= requiredFunding,
  };
}

export function formatEur(c: Cents): string {
  const sign = c < 0 ? '-' : '';
  const abs = Math.abs(c);
  const euros = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cents = (abs % 100).toString().padStart(2, '0');
  return `${sign}${euros},${cents} €`;
}
