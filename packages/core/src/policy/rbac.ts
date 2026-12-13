import type { Action, Actor, QualificationKind, Role } from '../types.js';

/** Actions anyone may perform, even without a role (transparency by default). */
export const PUBLIC_ACTIONS: readonly Action[] = [
  'parcel.read',
  'proposal.read',
  'ledger.read',
  'enterprise.read',
];

const ENGINEERS: Role[] = [
  'structural_engineer',
  'electrical_engineer',
  'plumbing_engineer',
  'fire_safety_engineer',
  'network_engineer',
  'arborist',
];

/** Role → permitted actions. RBAC is a necessary, never a sufficient, condition. */
export const ROLE_PERMISSIONS: Record<Role, readonly Action[]> = {
  founder: [
    'proposal.submit',
    'proposal.validate',
    'proposal.close_vote',
    'proposal.lock_capital',
    'proposal.assign_execution_team',
    'proposal.confirm_readiness',
    'proposal.cancel',
    'role.assign',
  ],
  shareholder: ['proposal.submit', 'proposal.vote', 'proposal.pledge', 'finance.view_detailed'],
  investor: ['proposal.pledge', 'finance.view_detailed'],
  contributor: ['proposal.submit'],
  expert_reviewer: ['proposal.validate', 'proposal.expert_review'],
  structural_engineer: ['proposal.submit', 'proposal.expert_review', 'milestone.attest'],
  electrical_engineer: [
    'proposal.submit',
    'proposal.expert_review',
    'milestone.attest',
    'evidence.attest',
  ],
  plumbing_engineer: [
    'proposal.submit',
    'proposal.expert_review',
    'milestone.attest',
    'evidence.attest',
  ],
  fire_safety_engineer: [
    'proposal.submit',
    'proposal.expert_review',
    'milestone.attest',
    'evidence.attest',
  ],
  network_engineer: [
    'proposal.submit',
    'proposal.expert_review',
    'milestone.attest',
    'evidence.attest',
  ],
  arborist: ['proposal.submit', 'proposal.expert_review', 'milestone.attest', 'evidence.attest'],
  lawyer: ['evidence.attest', 'finance.view_detailed'],
  accountant: ['evidence.attest', 'finance.view_detailed'],
  operations_manager: ['proposal.submit', 'proposal.assign_execution_team'],
  management_board: [
    'proposal.submit',
    'proposal.validate',
    'proposal.close_vote',
    'proposal.assign_execution_team',
    'proposal.confirm_readiness',
    'proposal.cancel',
    'role.assign',
    'evidence.revoke',
    'finance.view_detailed',
  ],
  security_officer: ['surveillance.footage.view', 'evidence.attest', 'evidence.revoke'],
  compliance_officer: ['actor.verify_identity', 'evidence.revoke'],
  treasurer: ['proposal.lock_capital', 'milestone.release', 'finance.view_detailed'],
  auditor: ['proposal.audit', 'finance.view_detailed'],
  inspector: ['milestone.attest', 'evidence.attest'],
  pentester: ['security.pentest.run'],
};

/**
 * Licensed roles are only effective while the holder has a valid qualification of this kind
 * issued for the site's jurisdiction.
 */
export const ROLE_QUALIFICATION: Partial<Record<Role, QualificationKind>> = {
  structural_engineer: 'structural_license',
  electrical_engineer: 'electrical_license',
  plumbing_engineer: 'plumbing_license',
  fire_safety_engineer: 'fire_safety_license',
  network_engineer: 'network_certification',
  arborist: 'arborist_certification',
  lawyer: 'bar_admission',
  accountant: 'certified_accountant',
  inspector: 'inspector_license',
  security_officer: 'security_certification',
  pentester: 'pentest_certification',
  auditor: 'audit_certification',
};

export const ENGINEER_ROLES: readonly Role[] = ENGINEERS;

export interface EffectiveRoleContext {
  now: Date;
  siteJurisdiction: string;
}

/** Why a role a person holds is not currently effective, or null if it is. */
export function roleIneffectiveReason(
  actor: Actor,
  role: Role,
  ctx: EffectiveRoleContext,
): string | null {
  if (!actor.roles.includes(role)) return 'ROLE_NOT_HELD';
  // Every role except plain contributor needs a verified identity to be effective.
  if (role !== 'contributor' && !actor.attributes.identityVerified) return 'IDENTITY_UNVERIFIED';
  const kind = ROLE_QUALIFICATION[role];
  if (!kind) return null;
  const q = actor.attributes.qualifications.find(
    (x) =>
      x.kind === kind &&
      x.jurisdiction === ctx.siteJurisdiction &&
      new Date(x.validUntil).getTime() > ctx.now.getTime(),
  );
  return q ? null : `QUALIFICATION_MISSING:${kind}`;
}

/** Roles that currently count for this actor (held + verified + licensed where required). */
export function effectiveRoles(actor: Actor, ctx: EffectiveRoleContext): Role[] {
  return actor.roles.filter((r) => roleIneffectiveReason(actor, r, ctx) === null);
}

export function rbacPermits(
  roles: readonly Role[],
  action: Action,
): { permitted: boolean; via: Role[] } {
  if (PUBLIC_ACTIONS.includes(action)) return { permitted: true, via: [] };
  const via = roles.filter((r) => ROLE_PERMISSIONS[r].includes(action));
  return { permitted: via.length > 0, via };
}
