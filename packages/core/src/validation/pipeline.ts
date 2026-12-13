import { createHash } from 'node:crypto';
import { CONSTITUTION } from '../config.js';
import { fundingPlan, formatEur, totalCost } from '../finance/funding.js';
import {
  DEVICE_TEST_SUITE,
  ENERGY_CLASSES,
  FIRE_CLASSES,
  type CatalogMaterial,
  type FireClass,
  type FireZone,
  type Finding,
  type Parcel,
  type ProjectCategory,
  type ProjectManifest,
  type Rect,
  type SiteGeometry,
  type StageName,
  type StageResult,
  type ValidationReport,
} from '../types.js';
import { parseManifest, REQUIRED_PACKAGE_PATHS } from './schema.js';

export interface ValidationContext {
  site: SiteGeometry;
  catalog: readonly CatalogMaterial[];
  now: Date;
}

const DEVICE_CATEGORIES: readonly ProjectCategory[] = [
  'robotics',
  'iot',
  'infrastructure_equipment',
  'surveillance',
];
const COMMERCIAL: readonly ProjectCategory[] = ['commercial_hospitality', 'commercial_retail'];

/** Worst reaction-to-fire class allowed per fire zone (EN 13501-1). Hedge-adjacent = non-combustible. */
export const MAX_FIRE_CLASS: Record<FireZone, FireClass> = {
  hedge_adjacent: 'A2',
  interior: 'B',
  open_air: 'C',
};

const err = (code: string, message: string): Finding => ({ code, severity: 'error', message });
const warn = (code: string, message: string): Finding => ({ code, severity: 'warning', message });

function stage(name: StageName, findings: Finding[]): StageResult {
  const status = findings.some((f) => f.severity === 'error')
    ? 'fail'
    : findings.some((f) => f.severity === 'warning')
      ? 'warn'
      : 'pass';
  return { stage: name, status, findings };
}

export function rectContains(outer: Rect, inner: Rect, eps = 1e-9): boolean {
  return (
    inner.x >= outer.x - eps &&
    inner.y >= outer.y - eps &&
    inner.x + inner.width <= outer.x + outer.width + eps &&
    inner.y + inner.depth <= outer.y + outer.depth + eps
  );
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.depth && b.y < a.y + a.depth;
}

export function manifestHash(m: ProjectManifest): string {
  return createHash('sha256').update(stableStringify(m)).digest('hex');
}

export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .filter((k) => o[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(',')}}`;
}

// ------------------------------------------------------------------ stages

export function schemaStage(input: unknown): { result: StageResult; manifest?: ProjectManifest } {
  const parsed = parseManifest(input);
  if (!parsed.ok) {
    return {
      result: stage(
        'schema',
        parsed.issues.map((i) => err('SCHEMA_INVALID', `${i.path || '(root)'}: ${i.message}`)),
      ),
    };
  }
  const m = parsed.manifest;
  const findings: Finding[] = [];
  for (const p of REQUIRED_PACKAGE_PATHS) {
    const present = p.endsWith('/')
      ? m.files.some((f) => f.startsWith(p) && f.length > p.length)
      : m.files.includes(p);
    if (!present) findings.push(err('PACKAGE_MISSING', `Package is missing ${p}`));
  }
  for (const f of m.files) {
    if (f.includes('..') || f.startsWith('/'))
      findings.push(err('PACKAGE_UNSAFE_PATH', `Unsafe path in package: ${f}`));
  }
  return { result: stage('schema', findings), manifest: m };
}

export function spatialStage(m: ProjectManifest, site: SiteGeometry): StageResult {
  const findings: Finding[] = [];
  const parcel = site.parcels.find((p) => p.id === m.parcelId);
  if (!parcel) return stage('spatial', [err('PARCEL_UNKNOWN', `Parcel ${m.parcelId} not found`)]);
  const fp = m.geometry.footprint;
  if (parcel.status !== 'available')
    findings.push(err('PARCEL_NOT_AVAILABLE', `Parcel ${parcel.id} is ${parcel.status}`));
  if (!parcel.allowedCategories.includes(m.category))
    findings.push(
      err('ZONE_USE_NOT_ALLOWED', `${m.category} is not permitted in ${parcel.zone} zone`),
    );
  if (!rectContains(parcel.bounds, fp))
    findings.push(err('OUTSIDE_PARCEL', 'Footprint extends beyond the parcel boundary'));
  if (m.geometry.heightM > parcel.maxHeightM)
    findings.push(
      err(
        'HEIGHT_EXCEEDED',
        `Height ${m.geometry.heightM} m exceeds parcel max ${parcel.maxHeightM} m`,
      ),
    );
  if (m.geometry.heightM > site.heightM)
    findings.push(
      err('ENVELOPE_EXCEEDED', `Height exceeds the living envelope (${site.heightM} m)`),
    );
  for (const r of parcel.reserved) {
    if (rectsOverlap(fp, r.rect))
      findings.push(
        err('RESERVED_AREA_COLLISION', `Collides with reserved area ${r.id}: ${r.reason}`),
      );
  }
  const area = fp.width * fp.depth;
  const parcelArea = parcel.bounds.width * parcel.bounds.depth;
  if (area > parcelArea * 0.85)
    findings.push(
      warn('LOW_CIRCULATION', 'Footprint covers more than 85 % of the parcel; check circulation'),
    );
  return stage('spatial', findings);
}

export function engineeringStage(m: ProjectManifest, parcel: Parcel | undefined): StageResult {
  if (!parcel) return stage('engineering', [err('PARCEL_UNKNOWN', 'Parcel not found')]);
  const g = m.geometry;
  const findings: Finding[] = [];
  if (g.floorLoadKnPerM2 > parcel.floorLoadCapacityKnPerM2)
    findings.push(
      err(
        'FLOOR_LOAD_EXCEEDED',
        `Floor load ${g.floorLoadKnPerM2} kN/m² > capacity ${parcel.floorLoadCapacityKnPerM2}`,
      ),
    );
  if (g.electricalDemandKw > parcel.electricalCapacityKw)
    findings.push(
      err(
        'ELECTRICAL_CAPACITY_EXCEEDED',
        `Demand ${g.electricalDemandKw} kW > connection ${parcel.electricalCapacityKw} kW`,
      ),
    );
  else if (g.electricalDemandKw > parcel.electricalCapacityKw * 0.8)
    findings.push(warn('ELECTRICAL_HEADROOM_LOW', 'Electrical demand above 80 % of connection'));
  if (g.waterDemandM3PerDay > parcel.waterCapacityM3PerDay)
    findings.push(
      err(
        'WATER_CAPACITY_EXCEEDED',
        `Water ${g.waterDemandM3PerDay} m³/day > capacity ${parcel.waterCapacityM3PerDay}`,
      ),
    );
  return stage('engineering', findings);
}

export function environmentalStage(
  m: ProjectManifest,
  catalog: readonly CatalogMaterial[],
): StageResult {
  const findings: Finding[] = [];
  const byId = new Map(catalog.map((c) => [c.id, c]));
  for (const item of m.materials) {
    const mat = byId.get(item.materialId);
    if (!mat) {
      findings.push(err('MATERIAL_NOT_IN_CATALOG', `Unknown material ${item.materialId}`));
      continue;
    }
    if (!mat.ecoCertified)
      findings.push(err('MATERIAL_NOT_ECO_CERTIFIED', `${mat.name} is not eco-certified`));
    if (!mat.recyclable)
      findings.push(warn('MATERIAL_NOT_RECYCLABLE', `${mat.name} is not recyclable`));
  }
  const ec = ENERGY_CLASSES.indexOf(m.sustainability.energyClass);
  if (ec > ENERGY_CLASSES.indexOf('B'))
    findings.push(err('ENERGY_CLASS_TOO_LOW', `Energy class ${m.sustainability.energyClass} < B`));
  else if (ec === ENERGY_CLASSES.indexOf('B'))
    findings.push(warn('ENERGY_CLASS_B', 'Energy class B accepted, A or better preferred'));
  if (
    m.geometry.electricalDemandKw > 0 &&
    m.sustainability.renewableShare < CONSTITUTION.minRenewableShare
  )
    findings.push(
      err(
        'RENEWABLE_SHARE_TOO_LOW',
        `Renewable share ${(m.sustainability.renewableShare * 100).toFixed(0)} % < ${CONSTITUTION.minRenewableShare * 100} %`,
      ),
    );
  return stage('environmental', findings);
}

export function safetyStage(
  m: ProjectManifest,
  parcel: Parcel | undefined,
  catalog: readonly CatalogMaterial[],
): StageResult {
  const findings: Finding[] = [];
  const byId = new Map(catalog.map((c) => [c.id, c]));
  if (parcel) {
    const worst = MAX_FIRE_CLASS[parcel.fireZone];
    for (const item of m.materials) {
      const mat = byId.get(item.materialId);
      if (mat?.livingPlant) {
        findings.push(
          warn(
            'LIVING_PLANT_FIRE_ASSESSMENT',
            `${mat.name} needs a site-specific fire assessment by a fire safety engineer`,
          ),
        );
        continue;
      }
      if (mat && FIRE_CLASSES.indexOf(mat.fireClass) > FIRE_CLASSES.indexOf(worst))
        findings.push(
          err(
            'FIRE_CLASS_NOT_ALLOWED',
            `${mat.name} is class ${mat.fireClass}; ${parcel.fireZone} zone allows ${worst} or better`,
          ),
        );
    }
  }
  if (m.safety.maxOccupancy > 0 && m.safety.fireExits < 1)
    findings.push(err('NO_FIRE_EXIT', 'Occupied space needs at least one fire exit'));
  if (m.safety.maxOccupancy > CONSTITUTION.twoExitOccupancy && m.safety.fireExits < 2)
    findings.push(
      err(
        'INSUFFICIENT_FIRE_EXITS',
        `More than ${CONSTITUTION.twoExitOccupancy} people need 2 exits`,
      ),
    );
  const isDevice = m.device?.isDevice || DEVICE_CATEGORIES.includes(m.category);
  if (isDevice) {
    const declared = m.device?.declaredTests ?? {};
    for (const t of DEVICE_TEST_SUITE) {
      const r = declared[t];
      if (r === undefined)
        findings.push(err('DEVICE_TEST_MISSING', `Required device test ${t} missing`));
      else if (r === 'fail') findings.push(err('DEVICE_TEST_FAILED', `Device test ${t} failed`));
    }
    // Contributor-supplied results are never trusted on their own.
    findings.push(
      warn(
        'INDEPENDENT_TEST_REQUIRED',
        'Declared device test results must be reproduced by an accredited lab before release',
      ),
    );
  }
  return stage('safety', findings);
}

export function financialStage(m: ProjectManifest): StageResult {
  const findings: Finding[] = [];
  const plan = fundingPlan(m.costs, m.requestedFunding);
  if (!plan.meetsMarginRule)
    findings.push(
      err(
        'MARGIN_RULE_VIOLATED',
        `Requested ${formatEur(plan.requestedFunding)} gives ${(plan.effectiveMargin * 100).toFixed(2)} % gross margin; ` +
          `the 40 % rule needs at least ${formatEur(plan.requiredFunding)} for costs of ${formatEur(plan.cost)} ` +
          `(a 40 % markup, ${formatEur(plan.markupAlternative)}, is not enough)`,
      ),
    );
  const base = m.costs.construction + m.costs.equipment;
  if (m.costs.contingency < Math.ceil(base * CONSTITUTION.minContingencyRate))
    findings.push(
      err(
        'CONTINGENCY_TOO_LOW',
        `Contingency must be at least ${CONSTITUTION.minContingencyRate * 100} % of construction + equipment`,
      ),
    );
  if (m.costs.management <= 0)
    findings.push(err('MANAGEMENT_BUDGET_MISSING', 'Project management must be budgeted'));
  if (COMMERCIAL.includes(m.category)) {
    if (m.costs.marketing < Math.ceil(totalCost(m.costs) * CONSTITUTION.minMarketingRateCommercial))
      findings.push(
        err(
          'MARKETING_BUDGET_TOO_LOW',
          `Commercial projects need marketing >= ${CONSTITUTION.minMarketingRateCommercial * 100} % of cost`,
        ),
      );
    if (!m.marketingPlan)
      findings.push(err('MARKETING_PLAN_MISSING', 'Commercial projects need a marketing plan'));
  }
  const msSum = m.milestones.reduce((s, x) => s + x.amount, 0);
  if (msSum !== m.requestedFunding)
    findings.push(
      err(
        'MILESTONES_DO_NOT_SUM',
        `Milestones sum to ${formatEur(msSum)} but requested funding is ${formatEur(m.requestedFunding)}`,
      ),
    );
  const last = m.milestones[m.milestones.length - 1];
  if (last && !last.requiredAttestations.includes('inspector'))
    findings.push(err('FINAL_INSPECTION_MISSING', 'The final milestone must require an inspector'));
  if (m.milestones.some((x) => x.amount > m.requestedFunding * 0.5) && m.milestones.length > 1)
    findings.push(warn('MILESTONE_CONCENTRATION', 'One milestone holds more than 50 % of funds'));
  return stage('financial', findings);
}

/**
 * Run the full server-side validation pipeline. Results submitted by the contributor's own AI are
 * ignored: everything is recomputed here from the manifest and the site's source of truth.
 */
export function validateProposal(input: unknown, ctx: ValidationContext): ValidationReport {
  const { result: schema, manifest } = schemaStage(input);
  if (!manifest) {
    return {
      passed: false,
      stages: [schema],
      validatedAt: ctx.now.toISOString(),
      manifestHash: '',
    };
  }
  const parcel = ctx.site.parcels.find((p) => p.id === manifest.parcelId);
  const stages: StageResult[] = [
    schema,
    spatialStage(manifest, ctx.site),
    engineeringStage(manifest, parcel),
    environmentalStage(manifest, ctx.catalog),
    safetyStage(manifest, parcel, ctx.catalog),
    financialStage(manifest),
  ];
  return {
    passed: stages.every((s) => s.status !== 'fail'),
    stages,
    validatedAt: ctx.now.toISOString(),
    manifestHash: manifestHash(manifest),
  };
}
