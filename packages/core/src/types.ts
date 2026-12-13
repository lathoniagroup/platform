/**
 * Core domain types for the Open Infrastructure Protocol (OIP).
 *
 * Money is always an integer number of euro cents. Never use floating point for money.
 * Lengths are metres, areas m², loads kN/m², power kW, water m³/day.
 */

export type Cents = number;
export type IsoDate = string;

export const ROLES = [
  'founder',
  'shareholder',
  'investor',
  'contributor',
  'expert_reviewer',
  'structural_engineer',
  'electrical_engineer',
  'plumbing_engineer',
  'fire_safety_engineer',
  'network_engineer',
  'arborist',
  'lawyer',
  'accountant',
  'operations_manager',
  'management_board',
  'security_officer',
  'compliance_officer',
  'treasurer',
  'auditor',
  'inspector',
  'pentester',
] as const;
export type Role = (typeof ROLES)[number];

export const ACTIONS = [
  'parcel.read',
  'proposal.read',
  'ledger.read',
  'enterprise.read',
  'finance.view_detailed',
  'proposal.submit',
  'proposal.validate',
  'proposal.vote',
  'proposal.close_vote',
  'proposal.expert_review',
  'proposal.pledge',
  'proposal.lock_capital',
  'proposal.assign_execution_team',
  'proposal.confirm_readiness',
  'proposal.cancel',
  'proposal.audit',
  'milestone.attest',
  'milestone.release',
  'evidence.attest',
  'evidence.revoke',
  'actor.verify_identity',
  'role.assign',
  'surveillance.footage.view',
  'security.pentest.run',
] as const;
export type Action = (typeof ACTIONS)[number];

export const QUALIFICATION_KINDS = [
  'electrical_license',
  'plumbing_license',
  'fire_safety_license',
  'structural_license',
  'network_certification',
  'arborist_certification',
  'bar_admission',
  'certified_accountant',
  'inspector_license',
  'security_certification',
  'pentest_certification',
  'audit_certification',
] as const;
export type QualificationKind = (typeof QUALIFICATION_KINDS)[number];

export interface Qualification {
  kind: QualificationKind;
  issuer: string;
  /** ISO 3166-1 alpha-2 country in which the licence is valid. */
  jurisdiction: string;
  validUntil: IsoDate;
}

export type KycLevel = 'none' | 'basic' | 'enhanced';

export interface ActorAttributes {
  identityVerified: boolean;
  /** Who verified the identity (actor id). Self-verification is rejected by policy. */
  identityVerifiedBy?: string;
  kycLevel: KycLevel;
  /** ISO 3166-1 alpha-2 country of residence. */
  jurisdiction: string;
  sanctionsScreened: boolean;
  ethicsAttested: boolean;
  qualifications: Qualification[];
  /** Number of shares held (prototype cap table; NOT a security token). */
  shares: number;
  /** Proposal ids or vendor ids the actor has a declared interest in. */
  declaredInterests: string[];
}

export interface Actor {
  id: string;
  displayName: string;
  roles: Role[];
  attributes: ActorAttributes;
}

// ---------------------------------------------------------------- Site & parcels

export type FireZone = 'hedge_adjacent' | 'interior' | 'open_air';

export const PROJECT_CATEGORIES = [
  'infrastructure_equipment',
  'it_infrastructure',
  'ai_innovation',
  'iot',
  'electrical',
  'plumbing',
  'fire_safety',
  'network',
  'cybersecurity',
  'surveillance',
  'vegetation',
  'robotics',
  'recreation',
  'commercial_hospitality',
  'commercial_retail',
] as const;
export type ProjectCategory = (typeof PROJECT_CATEGORIES)[number];

export interface Rect {
  /** Lower-left corner in site coordinates (m). */
  x: number;
  y: number;
  width: number;
  depth: number;
}

export interface Parcel {
  id: string;
  name: string;
  zone: 'commercial' | 'recreation' | 'technical' | 'green' | 'circulation';
  bounds: Rect;
  maxHeightM: number;
  allowedCategories: ProjectCategory[];
  floorLoadCapacityKnPerM2: number;
  electricalCapacityKw: number;
  waterCapacityM3PerDay: number;
  fireZone: FireZone;
  /** Areas inside the parcel that may not be built on (rails, exits, existing assets). */
  reserved: Array<{ id: string; reason: string; rect: Rect }>;
  status: 'available' | 'reserved' | 'occupied';
}

export interface SiteGeometry {
  id: string;
  name: string;
  jurisdiction: string;
  widthM: number;
  depthM: number;
  heightM: number;
  /** Width of the perimeter rail corridor used by the maintenance gantry (inner + outer). */
  railCorridorM: number;
  parcels: Parcel[];
}

/** EN 13501-1 reaction-to-fire classes, best first. */
export const FIRE_CLASSES = ['A1', 'A2', 'B', 'C', 'D', 'E', 'F'] as const;
export type FireClass = (typeof FIRE_CLASSES)[number];

export interface CatalogMaterial {
  id: string;
  name: string;
  unit: string;
  unitCost: Cents;
  fireClass: FireClass;
  ecoCertified: boolean;
  recyclable: boolean;
  embodiedCarbonKgPerUnit: number;
  /**
   * Living plants have no EN 13501-1 class. They are excluded from the class check and instead
   * require a site-specific fire assessment by a fire safety engineer (moisture, species, spacing).
   */
  livingPlant?: boolean;
}

// ---------------------------------------------------------------- Proposals

export const ENERGY_CLASSES = ['A+++', 'A++', 'A+', 'A', 'B', 'C', 'D', 'E', 'F', 'G'] as const;
export type EnergyClass = (typeof ENERGY_CLASSES)[number];

export const DEVICE_TEST_SUITE = [
  'electrical_safety',
  'emc',
  'ip_rating',
  'flammability',
  'mechanical_guarding',
  'emergency_stop',
] as const;
export type DeviceTest = (typeof DEVICE_TEST_SUITE)[number];

export interface CostBreakdown {
  construction: Cents;
  equipment: Cents;
  marketing: Cents;
  management: Cents;
  contingency: Cents;
  other: Cents;
}

export interface MilestonePlan {
  title: string;
  amount: Cents;
  requiredAttestations: Role[];
}

/** manifest.json of a standardized project package (OIP-<parcel>-<n>.zip). */
export interface ProjectManifest {
  schemaVersion: 'oip/1';
  title: string;
  summary: string;
  category: ProjectCategory;
  parcelId: string;
  version: string;
  authors: Array<{ name: string; actorId?: string }>;
  /** Paths contained in the package. Checked against the standard layout. */
  files: string[];
  geometry: {
    footprint: Rect;
    heightM: number;
    floorLoadKnPerM2: number;
    electricalDemandKw: number;
    waterDemandM3PerDay: number;
  };
  materials: Array<{ materialId: string; quantity: number }>;
  sustainability: { energyClass: EnergyClass; renewableShare: number };
  safety: { maxOccupancy: number; fireExits: number };
  device?: { isDevice: boolean; declaredTests: Partial<Record<DeviceTest, 'pass' | 'fail'>> };
  costs: CostBreakdown;
  requestedFunding: Cents;
  milestones: MilestonePlan[];
  vendors: string[];
  marketingPlan?: { channels: string[]; launchBudget: Cents };
}

export type ProposalStatus =
  | 'submitted'
  | 'validation_failed'
  | 'voting'
  | 'rejected'
  | 'approved'
  | 'capital_locked'
  | 'in_execution'
  | 'completed'
  | 'cancelled';

export const BALLOT_CHOICES = ['yes', 'no', 'abstain'] as const;

export interface Ballot {
  actorId: string;
  choice: (typeof BALLOT_CHOICES)[number];
  weight: number;
  at: IsoDate;
}

export interface VoteState {
  opensAt: IsoDate;
  closesAt: IsoDate;
  /** Share snapshot taken when the vote opened (prevents buying votes mid-vote). */
  snapshot: Record<string, number>;
  eligibleWeight: number;
  ballots: Ballot[];
  result?: VoteResult;
}

export interface VoteResult {
  passed: boolean;
  yes: number;
  no: number;
  abstain: number;
  participation: number;
  approval: number;
  reason: string;
}

export interface Attestation {
  role: Role;
  actorId: string;
  at: IsoDate;
  evidenceUri: string;
}

export interface Milestone extends MilestonePlan {
  index: number;
  attestations: Attestation[];
  releasedAt?: IsoDate;
  releasedBy?: string;
}

export interface ExecutionTeam {
  projectManagerId: string;
  procurementLeadId: string;
  contractorAgency: string;
  marketingLeadId?: string;
  assignedBy: string;
}

export interface Pledge {
  backerId: string;
  amount: Cents;
  at: IsoDate;
}

export interface ProposalEvent {
  action: Action | 'proposal.status';
  actorId: string;
  at: IsoDate;
  detail?: Record<string, unknown>;
}

export interface Proposal {
  id: string;
  proposerId: string;
  manifest: ProjectManifest;
  status: ProposalStatus;
  createdAt: IsoDate;
  validation?: ValidationReport;
  vote?: VoteState;
  pledges: Pledge[];
  lockedAmount: Cents;
  releasedAmount: Cents;
  executionTeam?: ExecutionTeam;
  readinessConfirmedBy?: string;
  milestones: Milestone[];
  history: ProposalEvent[];
}

// ---------------------------------------------------------------- Validation

export type StageName =
  'schema' | 'spatial' | 'engineering' | 'environmental' | 'safety' | 'financial';

export interface Finding {
  code: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface StageResult {
  stage: StageName;
  status: 'pass' | 'warn' | 'fail';
  findings: Finding[];
}

export interface ValidationReport {
  passed: boolean;
  stages: StageResult[];
  validatedAt: IsoDate;
  /** Hash of the manifest that was validated, so results cannot be reused for another package. */
  manifestHash: string;
}

// ---------------------------------------------------------------- Readiness

export const EVIDENCE_TYPES = [
  'company_registration',
  'bank_account_opened',
  'accounting_system_audited',
  'electrical_inspection',
  'plumbing_inspection',
  'fire_system_inspection',
  'network_commissioning',
  'penetration_test_report',
  'surveillance_commissioning',
  'privacy_impact_assessment',
  'vegetation_establishment_report',
  'machine_safety_certificate',
  'business_license',
  'audited_annual_report',
] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

export interface Evidence {
  id: string;
  type: EvidenceType;
  attestedBy: string;
  issuedAt: IsoDate;
  validUntil: IsoDate;
  uri: string;
  revoked?: boolean;
  sourceProposalId?: string;
}

export type CapabilityId =
  | 'legal_structure'
  | 'accounting'
  | 'financial_infrastructure'
  | 'operations_management'
  | 'electrical'
  | 'plumbing'
  | 'network'
  | 'vegetation'
  | 'fire_safety'
  | 'cybersecurity'
  | 'surveillance_4k'
  | 'robotics'
  | 'commercial_sales'
  | 'expansion_readiness';

export interface CapabilityRequirement {
  roles?: Array<{ role: Role; count: number }>;
  capabilities?: CapabilityId[];
  evidence?: EvidenceType[];
}

export interface CapabilityDefinition {
  id: CapabilityId;
  name: string;
  layer: string;
  description: string;
  requires: CapabilityRequirement;
}

export interface CapabilityStatus {
  id: CapabilityId;
  unlocked: boolean;
  missing: string[];
}

export const ENTERPRISE_STATES = [
  'Genesis',
  'Foundation',
  'Infrastructure',
  'Assurance',
  'Operational',
  'Commercial',
  'Expansion',
] as const;
export type EnterpriseState = (typeof ENTERPRISE_STATES)[number];

export interface ReadinessSnapshot {
  state: EnterpriseState;
  capabilities: Record<CapabilityId, CapabilityStatus>;
  nextState?: { state: EnterpriseState; missing: CapabilityId[] };
  computedAt: IsoDate;
}

// ---------------------------------------------------------------- Ledger

export interface LedgerEntry {
  seq: number;
  at: IsoDate;
  type: string;
  actorId: string;
  subjectId?: string;
  data: Record<string, unknown>;
  prevHash: string;
  hash: string;
}
