import type { ProjectManifest } from '../types.js';

/** A full, standard package listing. */
export function standardFiles(slug: string): string[] {
  return [
    'manifest.json',
    `01-concept/${slug}-concept.md`,
    '01-concept/psychology-of-space.md',
    `02-architecture/${slug}.ifc`,
    `02-architecture/${slug}-plan.dxf`,
    '03-engineering/calculations.pdf',
    '04-visualization/render-01.png',
    '04-visualization/model.glb',
    '05-sustainability/energy-and-materials.md',
    '06-validation/test-plan.md',
    '07-financial/bill-of-quantities.csv',
    '08-maintenance/lifecycle-plan.md',
    '09-security/risk-analysis.md',
    'PROJECT_REPORT.pdf',
  ];
}

/** Electrical distribution for the whole complex — a Genesis/Infrastructure capability project. */
export function electricalDistributionManifest(): ProjectManifest {
  return {
    schemaVersion: 'oip/1',
    title: 'Electrical Infrastructure v1.0 — glavna razvodna stanica',
    summary:
      'Main low-voltage distribution, protection and backup supply for the Living Center, including feeders to the commercial ring, the central park and the gantry depot.',
    category: 'electrical',
    parcelId: 'T-01',
    version: '1.0.0',
    authors: [{ name: 'Ingrid Berg', actorId: 'ingrid' }],
    files: standardFiles('electrical-distribution'),
    geometry: {
      footprint: { x: 136, y: 45, width: 10, depth: 12 },
      heightM: 4,
      floorLoadKnPerM2: 10,
      electricalDemandKw: 10,
      waterDemandM3PerDay: 0,
    },
    materials: [
      { materialId: 'steel-s355-recycled', quantity: 2 },
      { materialId: 'mineral-wool', quantity: 5 },
      { materialId: 'gypsum-board', quantity: 120 },
    ],
    sustainability: { energyClass: 'A', renewableShare: 0.3 },
    safety: { maxOccupancy: 0, fireExits: 1 },
    costs: {
      construction: 90_000_00,
      equipment: 60_000_00,
      marketing: 0,
      management: 12_000_00,
      contingency: 9_000_00,
      other: 0,
    },
    // 171 000 € cost / (1 − 0.40) = 285 000 €
    requestedFunding: 285_000_00,
    milestones: [
      {
        title: 'Projekt i nabavka opreme',
        amount: 85_500_00,
        requiredAttestations: ['electrical_engineer'],
      },
      {
        title: 'Montaža i ožičenje',
        amount: 114_000_00,
        requiredAttestations: ['electrical_engineer'],
      },
      {
        title: 'Puštanje u rad i završna inspekcija',
        amount: 85_500_00,
        requiredAttestations: ['electrical_engineer', 'inspector'],
      },
    ],
    vendors: ['vendor-elektro-bih'],
  };
}

/** "WILD Coffee" — a commercial café in the north ring. */
export function wildCoffeeManifest(): ProjectManifest {
  return {
    schemaVersion: 'oip/1',
    title: 'WILD Coffee — kafić sa pogledom na centralni park',
    summary:
      'Energy-efficient café with 60 seats, natural materials, a full bar counter with display cases and a panoramic view onto the central park.',
    category: 'commercial_hospitality',
    parcelId: 'A-01',
    version: '1.0.0',
    authors: [{ name: 'Haruto Sato', actorId: 'haruto' }],
    files: standardFiles('wild-coffee'),
    geometry: {
      footprint: { x: 5, y: 82, width: 30, depth: 13 },
      heightM: 4.5,
      floorLoadKnPerM2: 4,
      electricalDemandKw: 45,
      waterDemandM3PerDay: 6,
    },
    materials: [
      { materialId: 'steel-s355-recycled', quantity: 6 },
      { materialId: 'glass-low-e', quantity: 140 },
      { materialId: 'clay-brick', quantity: 210 },
      { materialId: 'gypsum-board', quantity: 300 },
    ],
    sustainability: { energyClass: 'A+', renewableShare: 0.4 },
    safety: { maxOccupancy: 60, fireExits: 2 },
    costs: {
      construction: 95_000_00,
      equipment: 38_000_00,
      marketing: 9_000_00,
      management: 11_000_00,
      contingency: 7_000_00,
      other: 0,
    },
    // 160 000 € / 0.6 = 266 666.67 € (a 40 % markup would be only 224 000 €)
    requestedFunding: 26_666_667,
    milestones: [
      {
        title: 'Građevinski radovi i instalacije',
        amount: 10_000_000,
        requiredAttestations: ['electrical_engineer', 'inspector'],
      },
      { title: 'Oprema, šank i vitrine', amount: 10_000_000, requiredAttestations: ['inspector'] },
      {
        title: 'Otvaranje i marketing kampanja',
        amount: 6_666_667,
        requiredAttestations: ['inspector'],
      },
    ],
    vendors: ['vendor-coffee-equipment'],
    marketingPlan: {
      channels: ['instagram', 'tiktok', 'google-local'],
      launchBudget: 3_000_00,
    },
  };
}

/** Open-source hardware: willow maintenance gantry v1.1 (energy optimization). */
export function gantryV11Manifest(): ProjectManifest {
  return {
    schemaVersion: 'oip/1',
    title: 'Living Robotics gantry v1.1 — energetska optimizacija',
    summary:
      'Regenerative braking on the rail drives, PV on the depot roof and modular cutting heads with distance sensors; reduces gantry energy use for willow trimming.',
    category: 'robotics',
    parcelId: 'T-01',
    version: '1.1.0',
    authors: [{ name: 'Ingrid Berg', actorId: 'ingrid' }],
    files: standardFiles('gantry-v1-1'),
    geometry: {
      footprint: { x: 136, y: 60, width: 8, depth: 10 },
      heightM: 11,
      floorLoadKnPerM2: 12,
      electricalDemandKw: 18,
      waterDemandM3PerDay: 0,
    },
    materials: [
      { materialId: 'aluminium-recycled', quantity: 800 },
      { materialId: 'steel-s355-recycled', quantity: 1.5 },
      { materialId: 'solar-pv-module', quantity: 12 },
    ],
    sustainability: { energyClass: 'A++', renewableShare: 0.6 },
    safety: { maxOccupancy: 0, fireExits: 1 },
    device: {
      isDevice: true,
      declaredTests: {
        electrical_safety: 'pass',
        emc: 'pass',
        ip_rating: 'pass',
        flammability: 'pass',
        mechanical_guarding: 'pass',
        emergency_stop: 'pass',
      },
    },
    costs: {
      construction: 20_000_00,
      equipment: 70_000_00,
      marketing: 0,
      management: 7_000_00,
      contingency: 4_500_00,
      other: 0,
    },
    // 101 500 € / 0.6 = 169 166.67 €
    requestedFunding: 16_916_667,
    milestones: [
      { title: 'Prototip', amount: 6_000_000, requiredAttestations: ['electrical_engineer'] },
      {
        title: 'Laboratorijski testovi',
        amount: 5_000_000,
        requiredAttestations: ['electrical_engineer', 'inspector'],
      },
      { title: 'Ugradnja na šine', amount: 5_916_667, requiredAttestations: ['inspector'] },
    ],
    vendors: ['vendor-robotics-ba'],
  };
}
