// View models returned by @oip/api (kept local so the browser bundle does not pull in Node code).
export interface ActorView {
  id: string;
  displayName: string;
  roles: string[];
  effectiveRoles: string[];
  identityVerified: boolean;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  depth: number;
}

export interface Parcel {
  id: string;
  name: string;
  zone: string;
  bounds: Rect;
  maxHeightM: number;
  allowedCategories: string[];
  fireZone: string;
  reserved: Array<{ id: string; reason: string; rect: Rect }>;
  status: 'available' | 'reserved' | 'occupied';
}

export interface Site {
  name: string;
  widthM: number;
  depthM: number;
  heightM: number;
  railCorridorM: number;
  parcels: Parcel[];
}

export interface Readiness {
  state: string;
  capabilities: Record<string, { id: string; unlocked: boolean; missing: string[] }>;
  nextState?: { state: string; missing: string[] };
}

export interface ProposalSummary {
  id: string;
  title: string;
  category: string;
  parcelId: string;
  proposerId: string;
  status: string;
  requestedFunding: number;
  pledgedAmount: number;
  lockedAmount: number;
  releasedAmount: number;
  validationPassed: boolean;
}

export interface Finding {
  code: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface ProposalDetail {
  id: string;
  proposerId: string;
  status: string;
  manifest: {
    title: string;
    summary: string;
    category: string;
    parcelId: string;
    requestedFunding: number;
    milestones: Array<{ title: string; amount: number; requiredAttestations: string[] }>;
  };
  validation?: {
    passed: boolean;
    stages: Array<{ stage: string; status: string; findings: Finding[] }>;
  };
  vote?: {
    snapshot: Record<string, number>;
    ballots: Array<{ actorId: string; choice: string }>;
    closesAt: string;
    result?: { passed: boolean; reason: string };
  };
  pledges: Array<{ actorId: string; amount: number }>;
  lockedAmount: number;
  releasedAmount: number;
  milestones: Array<{
    index: number;
    title: string;
    amount: number;
    requiredAttestations: string[];
    attestations: Array<{ role: string; actorId: string }>;
    releasedAt?: string;
    releasedBy?: string;
  }>;
  funding: {
    cost: number;
    requiredFunding: number;
    effectiveMargin: number;
    meetsMarginRule: boolean;
  };
}

export interface LedgerEntry {
  seq: number;
  at: string;
  type: string;
  actorId: string;
  subjectId?: string;
  hash: string;
}

export interface Decision {
  allowed: boolean;
  reasons: string[];
  via: string[];
  evaluatedRules: string[];
}
