import { describe, expect, it } from 'vitest';
import {
  estimateProjectCost,
  formatEur,
  fundingPlan,
  fundingWithMarkup,
  grossMargin,
  MATERIAL_CATALOG,
  requiredFundingForMargin,
} from '../src/index.js';

describe('40 % gross margin rule', () => {
  it('160 000 € cost needs 266 666,67 € (not the 224 000 € of a 40 % markup)', () => {
    expect(requiredFundingForMargin(160_000_00)).toBe(26_666_667);
    expect(fundingWithMarkup(160_000_00)).toBe(224_000_00);
    expect(grossMargin(224_000_00, 160_000_00)).toBeCloseTo(0.2857, 4);
    expect(grossMargin(26_666_667, 160_000_00)).toBeGreaterThanOrEqual(0.4);
  });

  it('always satisfies the margin after rounding (property check)', () => {
    for (let c = 1; c < 2_000_000; c += 7_919) {
      const f = requiredFundingForMargin(c);
      expect(grossMargin(f, c)).toBeGreaterThanOrEqual(0.4);
      expect(grossMargin(f - 1, c)).toBeLessThan(0.4);
    }
  });

  it('rejects bad input', () => {
    expect(() => requiredFundingForMargin(-1)).toThrow(RangeError);
    expect(() => requiredFundingForMargin(1.5)).toThrow(RangeError);
    expect(() => requiredFundingForMargin(100, 1)).toThrow(RangeError);
    expect(grossMargin(0, 10)).toBe(0);
  });

  it('funding plan explains the numbers', () => {
    const p = fundingPlan(
      { construction: 100_00, equipment: 0, marketing: 0, management: 0, contingency: 0, other: 0 },
      150_00,
    );
    expect(p).toMatchObject({
      cost: 100_00,
      requiredFunding: 16_667,
      meetsMarginRule: false,
      companyMargin: 50_00,
    });
  });

  it('formats euro amounts', () => {
    expect(formatEur(26_666_667)).toBe('266.666,67 €');
    expect(formatEur(-5)).toBe('-0,05 €');
  });
});

describe('cost estimator', () => {
  it('estimates a café with marketing and the margin rule included', () => {
    const e = estimateProjectCost(
      {
        category: 'commercial_hospitality',
        areaM2: 390,
        materials: [
          { materialId: 'glass-low-e', quantity: 100 },
          { materialId: 'nope', quantity: 1 },
        ],
        equipment: 38_000_00,
      },
      MATERIAL_CATALOG,
    );
    expect(e.unknownMaterials).toEqual(['nope']);
    expect(e.costs.marketing).toBeGreaterThan(0);
    expect(e.requiredFunding).toBe(requiredFundingForMargin(e.totalCost));
  });

  it('non-commercial projects carry no marketing budget', () => {
    const e = estimateProjectCost(
      { category: 'electrical', areaM2: 100, materials: [] },
      MATERIAL_CATALOG,
    );
    expect(e.costs.marketing).toBe(0);
    expect(e.costs.equipment).toBe(0);
  });
});
