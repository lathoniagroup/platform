import { CONSTITUTION } from './config.js';
import {
  CATEGORY_RELEASE_REQUIREMENTS,
  CATEGORY_SUBMIT_REQUIREMENTS,
} from './readiness/catalog.js';
import { MAX_FIRE_CLASS } from './validation/pipeline.js';
import { REQUIRED_PACKAGE_PATHS } from './validation/schema.js';
import type { Parcel, SiteGeometry } from './types.js';

export interface BuildingRules {
  parcelId: string;
  zone: Parcel['zone'];
  status: Parcel['status'];
  bounds: Parcel['bounds'];
  maxHeightM: number;
  allowedCategories: Parcel['allowedCategories'];
  floorLoadCapacityKnPerM2: number;
  electricalCapacityKw: number;
  waterCapacityM3PerDay: number;
  fireZone: Parcel['fireZone'];
  worstAllowedFireClass: string;
  reserved: Parcel['reserved'];
  railCorridorM: number;
  finance: {
    grossMarginRate: number;
    minContingencyRate: number;
    minMarketingRateCommercial: number;
  };
  minRenewableShare: number;
  twoExitOccupancy: number;
  requiredPackagePaths: readonly string[];
  readiness: Record<string, { submit: string[]; release: string[] }>;
  notes: string[];
}

/** Everything a designer (human or AI) must respect on one parcel, in one machine-readable object. */
export function buildingRules(site: SiteGeometry, parcelId: string): BuildingRules | undefined {
  const p = site.parcels.find((x) => x.id === parcelId);
  if (!p) return undefined;
  const readiness: BuildingRules['readiness'] = {};
  for (const c of p.allowedCategories) {
    readiness[c] = {
      submit: [...CATEGORY_SUBMIT_REQUIREMENTS[c]],
      release: [...CATEGORY_RELEASE_REQUIREMENTS[c]],
    };
  }
  return {
    parcelId: p.id,
    zone: p.zone,
    status: p.status,
    bounds: p.bounds,
    maxHeightM: Math.min(p.maxHeightM, site.heightM),
    allowedCategories: p.allowedCategories,
    floorLoadCapacityKnPerM2: p.floorLoadCapacityKnPerM2,
    electricalCapacityKw: p.electricalCapacityKw,
    waterCapacityM3PerDay: p.waterCapacityM3PerDay,
    fireZone: p.fireZone,
    worstAllowedFireClass: MAX_FIRE_CLASS[p.fireZone],
    reserved: p.reserved,
    railCorridorM: site.railCorridorM,
    finance: {
      grossMarginRate: CONSTITUTION.grossMarginRate,
      minContingencyRate: CONSTITUTION.minContingencyRate,
      minMarketingRateCommercial: CONSTITUTION.minMarketingRateCommercial,
    },
    minRenewableShare: CONSTITUTION.minRenewableShare,
    twoExitOccupancy: CONSTITUTION.twoExitOccupancy,
    requiredPackagePaths: REQUIRED_PACKAGE_PATHS,
    readiness,
    notes: [
      'Footprint must stay inside the parcel bounds and must not overlap any reserved rectangle.',
      'The gantry rail corridor along the hedge must stay clear; living willow is the structure.',
      `Funding must give a gross margin of at least ${CONSTITUTION.grossMarginRate * 100} % (margin, not markup).`,
      'Milestones must sum to the requested funding; the last one needs a final inspection.',
    ],
  };
}
