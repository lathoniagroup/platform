import type {
  CapabilityDefinition,
  CapabilityId,
  EnterpriseState,
  EvidenceType,
  ProjectCategory,
  Role,
} from '../types.js';

/**
 * Capability dependency graph ("Enterprise Genesis Protocol").
 * A capability is unlocked only while ALL of its requirements hold. Requirements are re-evaluated
 * on every read, so an expired licence, revoked evidence or a departed officer re-locks it.
 */
export const CAPABILITIES: readonly CapabilityDefinition[] = [
  {
    id: 'legal_structure',
    name: 'Pravna struktura',
    layer: 'Governance',
    description: 'Registered legal entity with a verified, licensed lawyer.',
    requires: { roles: [{ role: 'lawyer', count: 1 }], evidence: ['company_registration'] },
  },
  {
    id: 'accounting',
    name: 'Računovodstvo',
    layer: 'Governance',
    description: 'Verified certified accountant and an audited accounting system.',
    requires: {
      roles: [{ role: 'accountant', count: 1 }],
      evidence: ['accounting_system_audited'],
    },
  },
  {
    id: 'financial_infrastructure',
    name: 'Finansijska infrastruktura',
    layer: 'Governance',
    description: 'Bank account, treasurer and auditor in place. Required before any funds move.',
    requires: {
      roles: [
        { role: 'treasurer', count: 1 },
        { role: 'auditor', count: 1 },
      ],
      capabilities: ['legal_structure', 'accounting'],
      evidence: ['bank_account_opened'],
    },
  },
  {
    id: 'operations_management',
    name: 'Operativna uprava',
    layer: 'Governance',
    description: 'Verified operations manager and at least two verified board members.',
    requires: {
      roles: [
        { role: 'operations_manager', count: 1 },
        { role: 'management_board', count: 2 },
      ],
      capabilities: ['legal_structure'],
    },
  },
  {
    id: 'electrical',
    name: 'Elektroenergetika',
    layer: 'Electrical',
    description: 'Power distribution installed and inspected by a licensed electrical engineer.',
    requires: {
      roles: [{ role: 'electrical_engineer', count: 1 }],
      evidence: ['electrical_inspection'],
    },
  },
  {
    id: 'plumbing',
    name: 'Hidroinstalacije',
    layer: 'Hydraulic',
    description: 'Water supply, drainage and rainwater harvesting inspected.',
    requires: {
      roles: [{ role: 'plumbing_engineer', count: 1 }],
      evidence: ['plumbing_inspection'],
    },
  },
  {
    id: 'network',
    name: 'Mrežna infrastruktura',
    layer: 'Network',
    description: 'Fibre, Wi-Fi and industrial networks commissioned.',
    requires: {
      roles: [{ role: 'network_engineer', count: 1 }],
      capabilities: ['electrical'],
      evidence: ['network_commissioning'],
    },
  },
  {
    id: 'vegetation',
    name: 'Vegetacija',
    layer: 'Botanical',
    description: 'Hybrid willow envelope established; root barriers and irrigation verified.',
    requires: {
      roles: [{ role: 'arborist', count: 1 }],
      capabilities: ['plumbing'],
      evidence: ['vegetation_establishment_report'],
    },
  },
  {
    id: 'fire_safety',
    name: 'Protivpožarna zaštita',
    layer: 'Fire Safety',
    description: 'Detection, suppression and evacuation integrated with the structure and hedge.',
    requires: {
      roles: [{ role: 'fire_safety_engineer', count: 1 }],
      capabilities: ['electrical', 'plumbing'],
      evidence: ['fire_system_inspection'],
    },
  },
  {
    id: 'cybersecurity',
    name: 'Cybersecurity',
    layer: 'Intelligence',
    description: 'Security officer appointed and an independent penetration test passed.',
    requires: {
      roles: [{ role: 'security_officer', count: 1 }],
      capabilities: ['network'],
      evidence: ['penetration_test_report'],
    },
  },
  {
    id: 'surveillance_4k',
    name: 'Videonadzor 4K',
    layer: 'Surveillance',
    description:
      '4K optical-zoom cameras with encrypted storage and access logs. Requires a verified board member as ethical owner and a privacy impact assessment.',
    requires: {
      roles: [
        { role: 'management_board', count: 1 },
        { role: 'security_officer', count: 1 },
      ],
      capabilities: ['network', 'cybersecurity', 'electrical'],
      evidence: ['surveillance_commissioning', 'privacy_impact_assessment'],
    },
  },
  {
    id: 'robotics',
    name: 'Industrijska robotika',
    layer: 'Robotics',
    description: 'Rail-mounted willow maintenance gantry certified for machine safety.',
    requires: {
      capabilities: ['electrical', 'vegetation'],
      evidence: ['machine_safety_certificate'],
    },
  },
  {
    id: 'commercial_sales',
    name: 'Komercijalno poslovanje',
    layer: 'Commercial',
    description:
      'Sales may start: management, accounting, legal, safety and surveillance in place.',
    requires: {
      capabilities: [
        'operations_management',
        'financial_infrastructure',
        'fire_safety',
        'surveillance_4k',
      ],
      evidence: ['business_license'],
    },
  },
  {
    id: 'expansion_readiness',
    name: 'Spremnost za širenje',
    layer: 'Governance',
    description: 'Audited annual report on a commercially operating site.',
    requires: { capabilities: ['commercial_sales'], evidence: ['audited_annual_report'] },
  },
];

export const CAPABILITY_BY_ID: ReadonlyMap<CapabilityId, CapabilityDefinition> = new Map(
  CAPABILITIES.map((c) => [c.id, c]),
);

/** Cumulative capabilities required to be in each enterprise state. */
export const STATE_REQUIREMENTS: Record<EnterpriseState, CapabilityId[]> = {
  Genesis: [],
  Foundation: ['legal_structure', 'accounting', 'financial_infrastructure'],
  Infrastructure: ['electrical', 'plumbing', 'network', 'vegetation'],
  Assurance: ['fire_safety', 'cybersecurity', 'surveillance_4k'],
  Operational: ['operations_management', 'robotics'],
  Commercial: ['commercial_sales'],
  Expansion: ['expansion_readiness'],
};

/** Capabilities that must be unlocked to SUBMIT a proposal of a given category. */
export const CATEGORY_SUBMIT_REQUIREMENTS: Record<ProjectCategory, CapabilityId[]> = {
  infrastructure_equipment: [],
  it_infrastructure: [],
  ai_innovation: [],
  iot: [],
  electrical: [],
  plumbing: [],
  fire_safety: [],
  network: [],
  cybersecurity: [],
  surveillance: [],
  vegetation: [],
  robotics: [],
  recreation: [],
  // "No sales-related project until a verified operations manager, accountant and lawyer exist."
  commercial_hospitality: ['operations_management', 'accounting', 'legal_structure'],
  commercial_retail: ['operations_management', 'accounting', 'legal_structure'],
};

/** Capabilities that must STILL be unlocked whenever funds are released for a category. */
export const CATEGORY_RELEASE_REQUIREMENTS: Record<ProjectCategory, CapabilityId[]> = {
  infrastructure_equipment: ['financial_infrastructure'],
  it_infrastructure: ['financial_infrastructure'],
  ai_innovation: ['financial_infrastructure'],
  iot: ['financial_infrastructure', 'network'],
  electrical: ['financial_infrastructure'],
  plumbing: ['financial_infrastructure'],
  network: ['financial_infrastructure', 'electrical'],
  vegetation: ['financial_infrastructure', 'plumbing'],
  fire_safety: ['financial_infrastructure', 'electrical', 'plumbing'],
  cybersecurity: ['financial_infrastructure', 'network'],
  surveillance: ['financial_infrastructure', 'network', 'electrical', 'cybersecurity'],
  robotics: ['financial_infrastructure', 'electrical', 'vegetation'],
  recreation: ['financial_infrastructure', 'fire_safety'],
  commercial_hospitality: ['financial_infrastructure', 'commercial_sales'],
  commercial_retail: ['financial_infrastructure', 'commercial_sales'],
};

/** Categories whose proposer must be a verified management board member. */
export const BOARD_ONLY_CATEGORIES: readonly ProjectCategory[] = ['surveillance'];

/** Evidence produced when a completed proposal of this category passes final inspection. */
export const CATEGORY_COMPLETION_EVIDENCE: Partial<Record<ProjectCategory, EvidenceType>> = {
  electrical: 'electrical_inspection',
  plumbing: 'plumbing_inspection',
  network: 'network_commissioning',
  fire_safety: 'fire_system_inspection',
  surveillance: 'surveillance_commissioning',
  vegetation: 'vegetation_establishment_report',
  robotics: 'machine_safety_certificate',
};

/** Who may attest each kind of evidence (effective role required). */
export const EVIDENCE_ATTESTERS: Record<EvidenceType, Role[]> = {
  company_registration: ['lawyer'],
  business_license: ['lawyer'],
  bank_account_opened: ['accountant'],
  accounting_system_audited: ['accountant'],
  audited_annual_report: ['accountant'],
  electrical_inspection: ['inspector', 'electrical_engineer'],
  plumbing_inspection: ['inspector', 'plumbing_engineer'],
  fire_system_inspection: ['inspector', 'fire_safety_engineer'],
  network_commissioning: ['network_engineer', 'inspector'],
  penetration_test_report: ['security_officer'],
  surveillance_commissioning: ['inspector', 'security_officer'],
  privacy_impact_assessment: ['security_officer', 'lawyer'],
  vegetation_establishment_report: ['arborist'],
  machine_safety_certificate: ['inspector'],
};
