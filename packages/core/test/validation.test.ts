import { describe, expect, it } from 'vitest';
import {
  electricalDistributionManifest,
  gantryV11Manifest,
  LIVING_CENTER,
  manifestHash,
  MATERIAL_CATALOG,
  rectContains,
  rectsOverlap,
  validateProposal,
  wildCoffeeManifest,
  type ProjectManifest,
  type ValidationReport,
} from '../src/index.js';
import { NOW } from './helpers.js';

const ctx = { site: LIVING_CENTER, catalog: MATERIAL_CATALOG, now: NOW };
const run = (m: unknown) => validateProposal(m, ctx);
const codes = (r: ValidationReport) => r.stages.flatMap((s) => s.findings.map((f) => f.code));
const errors = (r: ValidationReport) =>
  r.stages.flatMap((s) => s.findings.filter((f) => f.severity === 'error').map((f) => f.code));
function mut(fn: (m: ProjectManifest) => void, base = wildCoffeeManifest()): ProjectManifest {
  fn(base);
  return base;
}

describe('reference packages pass the pipeline', () => {
  it.each([
    ['electrical', electricalDistributionManifest()],
    ['café', wildCoffeeManifest()],
    ['gantry v1.1', gantryV11Manifest()],
  ])('%s', (_n, m) => {
    const r = run(m);
    expect(errors(r)).toEqual([]);
    expect(r.passed).toBe(true);
    expect(r.manifestHash).toBe(manifestHash(m));
  });
});

describe('schema stage', () => {
  it('rejects garbage and unknown fields with paths', () => {
    const r = run({ schemaVersion: 'oip/1', title: 'x' });
    expect(r.passed).toBe(false);
    expect(r.stages).toHaveLength(1);
    const extra = run({ ...wildCoffeeManifest(), hacked: true });
    expect(extra.passed).toBe(false);
  });

  it('requires the standard package layout and safe paths', () => {
    const r = run(mut((m) => (m.files = ['manifest.json', '../../etc/passwd'])));
    expect(errors(r)).toContain('PACKAGE_MISSING');
    expect(errors(r)).toContain('PACKAGE_UNSAFE_PATH');
  });
});

describe('spatial stage', () => {
  it('detects boundary, height, zone and reserved-area violations', () => {
    expect(errors(run(mut((m) => (m.geometry.footprint.x = 30))))).toContain('OUTSIDE_PARCEL');
    expect(errors(run(mut((m) => (m.geometry.heightM = 10))))).toContain('HEIGHT_EXCEEDED');
    expect(errors(run(mut((m) => (m.category = 'robotics'))))).toContain('ZONE_USE_NOT_ALLOWED');
    const exit = mut((m) => {
      m.parcelId = 'A-02';
      m.geometry.footprint = { x: 42, y: 82, width: 30, depth: 13 };
    });
    expect(errors(run(exit))).toContain('RESERVED_AREA_COLLISION');
    expect(errors(run(mut((m) => (m.parcelId = 'A-04'))))).toContain('PARCEL_NOT_AVAILABLE');
    expect(errors(run(mut((m) => (m.parcelId = 'Z-99'))))).toContain('PARCEL_UNKNOWN');
  });

  it('the gantry cannot be placed over its own depot', () => {
    const r = run(
      mut(
        (m) => (m.geometry.footprint = { x: 122, y: 22, width: 8, depth: 10 }),
        gantryV11Manifest(),
      ),
    );
    expect(errors(r)).toContain('RESERVED_AREA_COLLISION');
  });

  it('warns about low circulation and envelope height', () => {
    const r = run(mut((m) => (m.geometry.footprint = { x: 3, y: 80, width: 37, depth: 17 })));
    expect(codes(r)).toContain('LOW_CIRCULATION');
    const tall = run(mut((m) => (m.geometry.heightM = 14), gantryV11Manifest()));
    expect(errors(tall)).toEqual(expect.arrayContaining(['HEIGHT_EXCEEDED', 'ENVELOPE_EXCEEDED']));
  });

  it('geometry helpers', () => {
    expect(
      rectContains({ x: 0, y: 0, width: 10, depth: 10 }, { x: 0, y: 0, width: 10, depth: 10 }),
    ).toBe(true);
    expect(
      rectsOverlap({ x: 0, y: 0, width: 5, depth: 5 }, { x: 5, y: 0, width: 5, depth: 5 }),
    ).toBe(false);
  });
});

describe('engineering stage', () => {
  it('checks floor load, electrical and water capacity', () => {
    const r = run(
      mut((m) => {
        m.geometry.floorLoadKnPerM2 = 6;
        m.geometry.electricalDemandKw = 130;
        m.geometry.waterDemandM3PerDay = 20;
      }),
    );
    expect(errors(r)).toEqual(
      expect.arrayContaining([
        'FLOOR_LOAD_EXCEEDED',
        'ELECTRICAL_CAPACITY_EXCEEDED',
        'WATER_CAPACITY_EXCEEDED',
      ]),
    );
    expect(codes(run(mut((m) => (m.geometry.electricalDemandKw = 100))))).toContain(
      'ELECTRICAL_HEADROOM_LOW',
    );
  });
});

describe('environmental stage', () => {
  it('only eco-certified catalog materials, energy class B or better, renewables', () => {
    const r = run(
      mut((m) => {
        m.materials.push(
          { materialId: 'pvc-panel', quantity: 10 },
          { materialId: 'unobtainium', quantity: 1 },
        );
        m.sustainability = { energyClass: 'C', renewableShare: 0.1 };
      }),
    );
    expect(errors(r)).toEqual(
      expect.arrayContaining([
        'MATERIAL_NOT_ECO_CERTIFIED',
        'MATERIAL_NOT_IN_CATALOG',
        'ENERGY_CLASS_TOO_LOW',
        'RENEWABLE_SHARE_TOO_LOW',
      ]),
    );
    expect(codes(r)).toContain('MATERIAL_NOT_RECYCLABLE');
    expect(codes(run(mut((m) => (m.sustainability.energyClass = 'B'))))).toContain(
      'ENERGY_CLASS_B',
    );
  });
});

describe('safety stage', () => {
  it('next to the willow hedge only non-combustible materials are allowed', () => {
    const r = run(mut((m) => m.materials.push({ materialId: 'clt-fr', quantity: 10 })));
    expect(errors(r)).toEqual(['FIRE_CLASS_NOT_ALLOWED']);
    // the same CLT is fine in the interior technical zone
    const t = run(
      mut(
        (m) => m.materials.push({ materialId: 'clt-fr', quantity: 1 }),
        electricalDistributionManifest(),
      ),
    );
    expect(errors(t)).toEqual([]);
  });

  it('living plants require a fire assessment instead of a class', () => {
    const r = run(
      mut((m) => m.materials.push({ materialId: 'willow-hybrid-plant', quantity: 40 })),
    );
    expect(codes(r)).toContain('LIVING_PLANT_FIRE_ASSESSMENT');
  });

  it('exits scale with occupancy', () => {
    expect(errors(run(mut((m) => (m.safety.fireExits = 1))))).toEqual(['INSUFFICIENT_FIRE_EXITS']);
    expect(errors(run(mut((m) => (m.safety = { maxOccupancy: 10, fireExits: 0 }))))).toEqual([
      'NO_FIRE_EXIT',
    ]);
  });

  it('devices must declare the whole test suite and still need an independent lab', () => {
    const r = run(
      mut((m) => {
        delete m.device!.declaredTests.emergency_stop;
        m.device!.declaredTests.emc = 'fail';
      }, gantryV11Manifest()),
    );
    expect(errors(r)).toEqual(
      expect.arrayContaining(['DEVICE_TEST_MISSING', 'DEVICE_TEST_FAILED']),
    );
    expect(codes(run(gantryV11Manifest()))).toContain('INDEPENDENT_TEST_REQUIRED');
  });
});

describe('financial stage', () => {
  it('enforces the 40 % gross margin (a 40 % markup fails)', () => {
    const r = run(
      mut((m) => {
        m.requestedFunding = 224_000_00;
        m.milestones = [{ title: 'Sve', amount: 224_000_00, requiredAttestations: ['inspector'] }];
      }),
    );
    expect(errors(r)).toEqual(['MARGIN_RULE_VIOLATED']);
    const msg = r.stages.find((s) => s.stage === 'financial')!.findings[0]!.message;
    expect(msg).toContain('266.666,67 €');
  });

  it('needs contingency, management, marketing and a plan for commercial projects', () => {
    const r = run(
      mut((m) => {
        m.costs.contingency = 0;
        m.costs.management = 0;
        m.costs.marketing = 0;
        delete m.marketingPlan;
      }),
    );
    expect(errors(r)).toEqual(
      expect.arrayContaining([
        'CONTINGENCY_TOO_LOW',
        'MANAGEMENT_BUDGET_MISSING',
        'MARKETING_BUDGET_TOO_LOW',
        'MARKETING_PLAN_MISSING',
      ]),
    );
  });

  it('milestones must sum to the funding and end with an inspection', () => {
    const r = run(
      mut((m) => {
        m.milestones[2]!.amount -= 1;
        m.milestones[2]!.requiredAttestations = ['electrical_engineer'];
      }),
    );
    expect(errors(r)).toEqual(
      expect.arrayContaining(['MILESTONES_DO_NOT_SUM', 'FINAL_INSPECTION_MISSING']),
    );
  });

  it('warns when one milestone holds most of the money', () => {
    const r = run(
      mut((m) => {
        m.milestones = [
          { title: 'Velika faza', amount: 20_000_000, requiredAttestations: ['inspector'] },
          { title: 'Mala faza', amount: 6_666_667, requiredAttestations: ['inspector'] },
        ];
      }),
    );
    expect(codes(r)).toContain('MILESTONE_CONCENTRATION');
    expect(r.passed).toBe(true);
  });
});

describe('buildingRules', () => {
  it('returns machine-readable rules for a parcel and undefined for unknown ones', async () => {
    const { buildingRules, LIVING_CENTER } = await import('../src/index.js');
    const r = buildingRules(LIVING_CENTER, 'A-01');
    expect(r?.worstAllowedFireClass).toBeDefined();
    expect(r?.maxHeightM).toBeLessThanOrEqual(13);
    expect(r?.finance.grossMarginRate).toBe(0.4);
    expect(Object.keys(r?.readiness ?? {})).toEqual(r?.allowedCategories);
    expect(buildingRules(LIVING_CENTER, 'Z-99')).toBeUndefined();
  });
});
