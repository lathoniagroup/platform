import type { Actor, ActorAttributes, CapabilityId, Proposal, Role } from '../src/index.js';
import { electricalDistributionManifest } from '../src/index.js';

export const NOW = new Date('2026-12-12T12:00:00.000Z');
export const FUTURE = '2030-01-01T00:00:00.000Z';
export const PAST = '2026-01-01T00:00:00.000Z';

export function mkActor(id: string, roles: Role[], attrs: Partial<ActorAttributes> = {}): Actor {
  return {
    id,
    displayName: id,
    roles,
    attributes: {
      identityVerified: true,
      kycLevel: 'basic',
      jurisdiction: 'BA',
      sanctionsScreened: true,
      ethicsAttested: true,
      qualifications: [],
      shares: 0,
      declaredInterests: [],
      ...attrs,
    },
  };
}

export function licensed(
  id: string,
  role: Role,
  kind: ActorAttributes['qualifications'][number]['kind'],
  extra: Partial<ActorAttributes> = {},
): Actor {
  return mkActor(id, [role], {
    qualifications: [{ kind, issuer: 'test', jurisdiction: 'BA', validUntil: FUTURE }],
    ...extra,
  });
}

export function env(unlocked: CapabilityId[] = []) {
  return { now: NOW, siteJurisdiction: 'BA', unlocked: new Set<CapabilityId>(unlocked) };
}

export function mkProposal(over: Partial<Proposal> = {}): Proposal {
  const manifest = electricalDistributionManifest();
  return {
    id: 'OIP-T01-00001',
    proposerId: 'ingrid',
    manifest,
    status: 'in_execution',
    createdAt: NOW.toISOString(),
    pledges: [],
    lockedAmount: manifest.requestedFunding,
    releasedAmount: 0,
    milestones: manifest.milestones.map((m, index) => ({ ...m, index, attestations: [] })),
    history: [],
    ...over,
  };
}
