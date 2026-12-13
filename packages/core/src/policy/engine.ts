import { CONSTITUTION } from '../config.js';
import {
  BOARD_ONLY_CATEGORIES,
  CATEGORY_RELEASE_REQUIREMENTS,
  CATEGORY_SUBMIT_REQUIREMENTS,
  EVIDENCE_ATTESTERS,
} from '../readiness/catalog.js';
import type {
  Action,
  Actor,
  CapabilityId,
  Cents,
  EvidenceType,
  IsoDate,
  ProjectCategory,
  Proposal,
  Role,
} from '../types.js';
import { effectiveRoles, PUBLIC_ACTIONS, rbacPermits, roleIneffectiveReason } from './rbac.js';

export type PolicyResource =
  | { kind: 'none' }
  | { kind: 'new_proposal'; category: ProjectCategory; amount: Cents; vendors: string[] }
  | {
      kind: 'proposal';
      proposal: Proposal;
      milestoneIndex?: number;
      amount?: Cents;
      attestationRole?: Role;
    }
  | { kind: 'actor'; targetActorId: string; role?: Role }
  | { kind: 'evidence'; evidenceType: EvidenceType }
  | {
      kind: 'pentest';
      target: string;
      authorizations: Array<{ actorId: string; target: string; validUntil: IsoDate }>;
    }
  | { kind: 'surveillance'; purpose: string; caseId?: string };

export interface PolicyEnvironment {
  now: Date;
  siteJurisdiction: string;
  unlocked: ReadonlySet<CapabilityId>;
}

export interface PolicyRequest {
  subject: Actor;
  action: Action;
  resource: PolicyResource;
  env: PolicyEnvironment;
}

export interface PolicyDecision {
  allowed: boolean;
  /** Machine-readable reason codes; empty when allowed. */
  reasons: string[];
  /** Effective roles through which RBAC granted the action. */
  via: Role[];
  /** Ids of every rule that was evaluated (for audit). */
  evaluatedRules: string[];
}

interface Rule {
  id: string;
  description: string;
  /** Actions this rule applies to; 'mutating' = every non-public action. */
  appliesTo: readonly Action[] | 'mutating';
  /** Returns violation codes (empty = rule satisfied). */
  check(req: PolicyRequest, roles: readonly Role[]): string[];
}

const MONEY_ACTIONS: readonly Action[] = [
  'proposal.pledge',
  'proposal.lock_capital',
  'milestone.release',
];

/** Everything the proposer of a proposal may NOT do on their own proposal (separation of duties). */
const PROPOSER_FORBIDDEN: readonly Action[] = [
  'proposal.vote',
  'proposal.close_vote',
  'proposal.expert_review',
  'proposal.lock_capital',
  'proposal.confirm_readiness',
  'proposal.audit',
  'milestone.attest',
  'milestone.release',
];

const CONFLICT_SENSITIVE: readonly Action[] = [
  'proposal.vote',
  'proposal.expert_review',
  'proposal.lock_capital',
  'proposal.confirm_readiness',
  'proposal.audit',
  'milestone.attest',
  'milestone.release',
];

function proposalOf(req: PolicyRequest): Proposal | undefined {
  return req.resource.kind === 'proposal' ? req.resource.proposal : undefined;
}

function actorsWhoDid(p: Proposal, action: Action): Set<string> {
  return new Set(p.history.filter((h) => h.action === action).map((h) => h.actorId));
}

function amountOf(req: PolicyRequest): Cents {
  const r = req.resource;
  if (r.kind === 'new_proposal') return r.amount;
  if (r.kind !== 'proposal') return 0;
  if (r.amount !== undefined) return r.amount;
  if (r.milestoneIndex !== undefined) return r.proposal.milestones[r.milestoneIndex]?.amount ?? 0;
  return r.proposal.manifest.requestedFunding;
}

export const RULES: readonly Rule[] = [
  {
    id: 'abac.identity_verified',
    description:
      'Every state-changing action requires a verified identity (drafting with an AI is free; submitting is accountable).',
    appliesTo: 'mutating',
    check: (req) => (req.subject.attributes.identityVerified ? [] : ['ABAC_IDENTITY_UNVERIFIED']),
  },
  {
    id: 'abac.sanctions',
    description:
      'Participants must be sanctions-screened and not resident in a blocked jurisdiction.',
    appliesTo: 'mutating',
    check: (req) => {
      const out: string[] = [];
      if (!req.subject.attributes.sanctionsScreened) out.push('ABAC_SANCTIONS_NOT_SCREENED');
      if (CONSTITUTION.blockedJurisdictions.includes(req.subject.attributes.jurisdiction))
        out.push('ABAC_JURISDICTION_BLOCKED');
      return out;
    },
  },
  {
    id: 'abac.kyc_money',
    description: 'Moving money requires KYC; high-value transactions require enhanced KYC.',
    appliesTo: MONEY_ACTIONS,
    check: (req) => {
      const lvl = req.subject.attributes.kycLevel;
      if (lvl === 'none') return ['ABAC_KYC_REQUIRED'];
      if (amountOf(req) >= CONSTITUTION.highValueThreshold && lvl !== 'enhanced')
        return ['ABAC_KYC_ENHANCED_REQUIRED'];
      return [];
    },
  },
  {
    id: 'abac.voting_kyc',
    description: 'Shareholder votes require at least basic KYC.',
    appliesTo: ['proposal.vote'],
    check: (req) => (req.subject.attributes.kycLevel === 'none' ? ['ABAC_KYC_REQUIRED'] : []),
  },
  {
    id: 'abac.ethics',
    description:
      'Access to people data, security testing and role administration requires an ethics attestation.',
    appliesTo: [
      'surveillance.footage.view',
      'security.pentest.run',
      'role.assign',
      'actor.verify_identity',
    ],
    check: (req) => (req.subject.attributes.ethicsAttested ? [] : ['ABAC_ETHICS_NOT_ATTESTED']),
  },
  {
    id: 'abac.conflict_of_interest',
    description: 'Declared interests in the proposal or any of its vendors disqualify the actor.',
    appliesTo: CONFLICT_SENSITIVE,
    check: (req) => {
      const p = proposalOf(req);
      if (!p) return [];
      const interests = new Set(req.subject.attributes.declaredInterests);
      if (interests.has(p.id) || p.manifest.vendors.some((v) => interests.has(v)))
        return ['ABAC_CONFLICT_OF_INTEREST'];
      return [];
    },
  },
  {
    id: 'sod.proposer',
    description:
      'The proposer cannot vote on, review, fund, confirm, attest, release or audit their own proposal.',
    appliesTo: PROPOSER_FORBIDDEN,
    check: (req) => {
      const p = proposalOf(req);
      return p && p.proposerId === req.subject.id ? ['SOD_PROPOSER'] : [];
    },
  },
  {
    id: 'sod.attestor_cannot_release',
    description: 'Whoever attested a milestone cannot release its funds.',
    appliesTo: ['milestone.release'],
    check: (req) => {
      const r = req.resource;
      if (r.kind !== 'proposal' || r.milestoneIndex === undefined) return [];
      const m = r.proposal.milestones[r.milestoneIndex];
      return m?.attestations.some((a) => a.actorId === req.subject.id)
        ? ['SOD_ATTESTOR_CANNOT_RELEASE']
        : [];
    },
  },
  {
    id: 'sod.single_attestation_per_milestone',
    description: 'One person provides at most one attestation per milestone (four-eyes principle).',
    appliesTo: ['milestone.attest'],
    check: (req) => {
      const r = req.resource;
      if (r.kind !== 'proposal' || r.milestoneIndex === undefined) return [];
      const m = r.proposal.milestones[r.milestoneIndex];
      return m?.attestations.some((a) => a.actorId === req.subject.id)
        ? ['SOD_DUPLICATE_ATTESTOR']
        : [];
    },
  },
  {
    id: 'sod.readiness_confirmer_cannot_release',
    description: 'The person who confirmed operational readiness cannot also release funds.',
    appliesTo: ['milestone.release'],
    check: (req) => {
      const p = proposalOf(req);
      return p && p.readinessConfirmedBy === req.subject.id ? ['SOD_CONFIRMER_CANNOT_RELEASE'] : [];
    },
  },
  {
    id: 'sod.auditor_independence',
    description:
      'An auditor must not have performed any operational action on the audited proposal.',
    appliesTo: ['proposal.audit'],
    check: (req) => {
      const p = proposalOf(req);
      if (!p) return [];
      const operational: Action[] = [
        'proposal.lock_capital',
        'proposal.assign_execution_team',
        'proposal.confirm_readiness',
        'milestone.attest',
        'milestone.release',
        'proposal.expert_review',
      ];
      return operational.some((a) => actorsWhoDid(p, a).has(req.subject.id))
        ? ['SOD_AUDITOR_NOT_INDEPENDENT']
        : [];
    },
  },
  {
    id: 'sod.no_self_administration',
    description: 'Nobody verifies their own identity or assigns roles to themselves.',
    appliesTo: ['actor.verify_identity', 'role.assign'],
    check: (req) =>
      req.resource.kind === 'actor' && req.resource.targetActorId === req.subject.id
        ? ['SOD_SELF_ADMINISTRATION']
        : [],
  },
  {
    id: 'abac.attestation_role',
    description:
      'A milestone attestation must be given under a role the milestone requires and that the attestor effectively holds.',
    appliesTo: ['milestone.attest'],
    check: (req, roles) => {
      const r = req.resource;
      if (r.kind !== 'proposal' || r.milestoneIndex === undefined || !r.attestationRole)
        return ['ABAC_ATTESTATION_ROLE_UNSPECIFIED'];
      const m = r.proposal.milestones[r.milestoneIndex];
      if (!m) return ['ABAC_MILESTONE_NOT_FOUND'];
      if (!m.requiredAttestations.includes(r.attestationRole))
        return ['ABAC_ATTESTATION_ROLE_NOT_REQUIRED'];
      if (!roles.includes(r.attestationRole)) {
        const why = roleIneffectiveReason(req.subject, r.attestationRole, req.env);
        return [`ABAC_ATTESTATION_ROLE_INEFFECTIVE:${why ?? 'unknown'}`];
      }
      return [];
    },
  },
  {
    id: 'abac.evidence_attester',
    description: 'Each evidence type may only be attested by its designated licensed roles.',
    appliesTo: ['evidence.attest'],
    check: (req, roles) => {
      if (req.resource.kind !== 'evidence') return ['ABAC_EVIDENCE_TYPE_UNSPECIFIED'];
      const allowed = EVIDENCE_ATTESTERS[req.resource.evidenceType];
      return allowed.some((r) => roles.includes(r)) ? [] : ['ABAC_EVIDENCE_ATTESTER_NOT_QUALIFIED'];
    },
  },
  {
    id: 'abac.treasury_limit',
    description:
      'Releases above the treasurer limit require the releaser to also sit on the board.',
    appliesTo: ['milestone.release'],
    check: (req, roles) =>
      amountOf(req) > CONSTITUTION.treasurerReleaseLimit && !roles.includes('management_board')
        ? ['ABAC_TREASURY_LIMIT_EXCEEDED']
        : [],
  },
  {
    id: 'readiness.category_submit',
    description:
      'The enterprise must have the capabilities a category depends on before such proposals are accepted (e.g. no sales projects without operations manager, accountant and lawyer).',
    appliesTo: ['proposal.submit'],
    check: (req) => {
      if (req.resource.kind !== 'new_proposal') return ['READINESS_CATEGORY_UNSPECIFIED'];
      return CATEGORY_SUBMIT_REQUIREMENTS[req.resource.category]
        .filter((c) => !req.env.unlocked.has(c))
        .map((c) => `READINESS_CAPABILITY_LOCKED:${c}`);
    },
  },
  {
    id: 'abac.board_only_categories',
    description:
      'Surveillance projects may only be proposed by a verified management board member.',
    appliesTo: ['proposal.submit'],
    check: (req, roles) => {
      if (req.resource.kind !== 'new_proposal') return [];
      return BOARD_ONLY_CATEGORIES.includes(req.resource.category) &&
        !roles.includes('management_board')
        ? ['ABAC_BOARD_MEMBER_REQUIRED']
        : [];
    },
  },
  {
    id: 'readiness.category_release',
    description: 'Funds are only released while the capabilities the category depends on hold.',
    appliesTo: ['milestone.release', 'proposal.confirm_readiness'],
    check: (req) => {
      const p = proposalOf(req);
      if (!p) return [];
      return CATEGORY_RELEASE_REQUIREMENTS[p.manifest.category]
        .filter((c) => !req.env.unlocked.has(c))
        .map((c) => `READINESS_CAPABILITY_LOCKED:${c}`);
    },
  },
  {
    id: 'readiness.surveillance_access',
    description:
      'Footage may be viewed only once the surveillance capability is live, for a stated purpose tied to a case.',
    appliesTo: ['surveillance.footage.view'],
    check: (req) => {
      const out: string[] = [];
      if (!req.env.unlocked.has('surveillance_4k'))
        out.push('READINESS_CAPABILITY_LOCKED:surveillance_4k');
      if (
        req.resource.kind !== 'surveillance' ||
        req.resource.purpose.trim().length < 10 ||
        !req.resource.caseId
      )
        out.push('ABAC_PURPOSE_AND_CASE_REQUIRED');
      return out;
    },
  },
  {
    id: 'abac.pentest_scope',
    description:
      'Security tests only against targets in a current written authorization for this tester.',
    appliesTo: ['security.pentest.run'],
    check: (req) => {
      const r = req.resource;
      if (r.kind !== 'pentest') return ['ABAC_PENTEST_SCOPE_REQUIRED'];
      const ok = r.authorizations.some(
        (a) =>
          a.actorId === req.subject.id &&
          a.target === r.target &&
          new Date(a.validUntil).getTime() > req.env.now.getTime(),
      );
      return ok ? [] : ['ABAC_PENTEST_OUT_OF_SCOPE'];
    },
  },
];

/**
 * Evaluate a request. Deny-overrides: RBAC must permit through an EFFECTIVE role, and every
 * applicable ABAC / SoD / readiness rule must pass. All violations are reported, not just the first.
 */
export function evaluate(req: PolicyRequest): PolicyDecision {
  const roles = effectiveRoles(req.subject, req.env);
  const rbac = rbacPermits(roles, req.action);
  const reasons: string[] = [];
  const evaluatedRules: string[] = ['rbac'];
  if (!rbac.permitted) {
    const held = rbacPermits(req.subject.roles, req.action);
    reasons.push(held.permitted ? 'RBAC_ROLE_NOT_EFFECTIVE' : 'RBAC_NO_ROLE');
  }
  const isPublic = PUBLIC_ACTIONS.includes(req.action);
  for (const rule of RULES) {
    const applies = rule.appliesTo === 'mutating' ? !isPublic : rule.appliesTo.includes(req.action);
    if (!applies) continue;
    evaluatedRules.push(rule.id);
    reasons.push(...rule.check(req, roles));
  }
  const unique = [...new Set(reasons)];
  return { allowed: unique.length === 0, reasons: unique, via: rbac.via, evaluatedRules };
}

export class PolicyError extends Error {
  readonly reasons: string[];
  constructor(action: Action, reasons: string[]) {
    super(`Policy denied ${action}: ${reasons.join(', ')}`);
    this.name = 'PolicyError';
    this.reasons = reasons;
  }
}

/** Throwing variant used by services: the ONLY gate in front of every state change. */
export function enforce(req: PolicyRequest): PolicyDecision {
  const d = evaluate(req);
  if (!d.allowed) throw new PolicyError(req.action, d.reasons);
  return d;
}

/** Human-readable descriptions of all rules (for docs, the web policy page and the MCP server). */
export function describeRules(): Array<{ id: string; description: string; appliesTo: string[] }> {
  return RULES.map((r) => ({
    id: r.id,
    description: r.description,
    appliesTo: r.appliesTo === 'mutating' ? ['*mutating*'] : [...r.appliesTo],
  }));
}
