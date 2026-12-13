import { requiredFundingForMargin, totalCost } from './funding.js';
import { CONSTITUTION } from '../config.js';
import type { CatalogMaterial, Cents, CostBreakdown, ProjectCategory } from '../types.js';

/** Indicative fit-out cost per m² by category (prototype reference values, EUR cents). */
export const FITOUT_COST_PER_M2: Record<ProjectCategory, Cents> = {
  infrastructure_equipment: 150_00,
  it_infrastructure: 400_00,
  ai_innovation: 350_00,
  iot: 200_00,
  electrical: 300_00,
  plumbing: 250_00,
  fire_safety: 280_00,
  network: 220_00,
  cybersecurity: 180_00,
  surveillance: 260_00,
  vegetation: 90_00,
  robotics: 500_00,
  recreation: 160_00,
  commercial_hospitality: 1_100_00,
  commercial_retail: 850_00,
};

export interface CostEstimateInput {
  category: ProjectCategory;
  areaM2: number;
  materials: Array<{ materialId: string; quantity: number }>;
  equipment?: Cents;
}

export interface CostEstimate {
  costs: CostBreakdown;
  totalCost: Cents;
  requiredFunding: Cents;
  unknownMaterials: string[];
  assumptions: string[];
}

/**
 * Indicative estimate used by the MCP server so an AI can propose a realistic budget.
 * It is an estimate for a proposal, not a quotation: procurement replaces it with real offers.
 */
export function estimateProjectCost(
  input: CostEstimateInput,
  catalog: readonly CatalogMaterial[],
): CostEstimate {
  const byId = new Map(catalog.map((m) => [m.id, m]));
  const unknownMaterials: string[] = [];
  let materials = 0;
  for (const it of input.materials) {
    const m = byId.get(it.materialId);
    if (!m) unknownMaterials.push(it.materialId);
    else materials += Math.round(m.unitCost * it.quantity);
  }
  const fitout = Math.round(FITOUT_COST_PER_M2[input.category] * input.areaM2);
  const construction = materials + fitout;
  const equipment = input.equipment ?? 0;
  const commercial = input.category.startsWith('commercial_');
  const management = Math.ceil((construction + equipment) * 0.08);
  const contingency = Math.ceil((construction + equipment) * 0.1);
  const pre = construction + equipment + management + contingency;
  const marketing = commercial ? Math.ceil(pre * 0.06) : 0;
  const costs: CostBreakdown = {
    construction,
    equipment,
    marketing,
    management,
    contingency,
    other: 0,
  };
  const total = totalCost(costs);
  return {
    costs,
    totalCost: total,
    requiredFunding: requiredFundingForMargin(total),
    unknownMaterials,
    assumptions: [
      `Fit-out ${FITOUT_COST_PER_M2[input.category] / 100} €/m² for ${input.category}`,
      'Management 8 %, contingency 10 % of construction + equipment',
      commercial ? 'Marketing 6 % of pre-marketing cost' : 'No marketing budget (non-commercial)',
      `Funding includes the ${CONSTITUTION.grossMarginRate * 100} % gross margin rule`,
    ],
  };
}
