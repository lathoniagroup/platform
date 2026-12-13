import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  effectiveRoles,
  evaluate,
  rbacPermits,
  ROLE_PERMISSIONS,
  ROLES,
  roleIneffectiveReason,
} from '../../src/index.js';
import { env, licensed, mkActor, NOW, PAST } from '../helpers.js';

const ctx = { now: NOW, siteJurisdiction: 'BA' };

describe('RBAC matrix', () => {
  it('only references known actions', () => {
    for (const r of ROLES) for (const a of ROLE_PERMISSIONS[r]) expect(ACTIONS).toContain(a);
  });

  it('public actions need no role', () => {
    const guest = mkActor('g', [], { identityVerified: false, sanctionsScreened: false });
    for (const a of ['parcel.read', 'proposal.read', 'ledger.read', 'enterprise.read'] as const) {
      expect(
        evaluate({ subject: guest, action: a, resource: { kind: 'none' }, env: env() }).allowed,
      ).toBe(true);
    }
  });

  it('denies an action no held role grants', () => {
    const d = evaluate({
      subject: mkActor('c', ['contributor']),
      action: 'milestone.release',
      resource: { kind: 'none' },
      env: env(),
    });
    expect(d.allowed).toBe(false);
    expect(d.reasons).toContain('RBAC_NO_ROLE');
  });

  it('only treasurers release money and only auditors audit', () => {
    const releasers = ROLES.filter((r) => rbacPermits([r], 'milestone.release').permitted);
    expect(releasers).toEqual(['treasurer']);
    const auditors = ROLES.filter((r) => rbacPermits([r], 'proposal.audit').permitted);
    expect(auditors).toEqual(['auditor']);
  });

  it('no single role can both attest and release', () => {
    for (const r of ROLES) {
      const p = ROLE_PERMISSIONS[r];
      expect(p.includes('milestone.attest') && p.includes('milestone.release')).toBe(false);
    }
  });
});

describe('effective roles (licensing)', () => {
  it('licensed role is effective with a valid local licence', () => {
    const k = licensed('k', 'electrical_engineer', 'electrical_license');
    expect(effectiveRoles(k, ctx)).toEqual(['electrical_engineer']);
  });

  it('expired licence makes the role ineffective', () => {
    const k = mkActor('k', ['electrical_engineer'], {
      qualifications: [
        { kind: 'electrical_license', issuer: 'x', jurisdiction: 'BA', validUntil: PAST },
      ],
    });
    expect(effectiveRoles(k, ctx)).toEqual([]);
    expect(roleIneffectiveReason(k, 'electrical_engineer', ctx)).toBe(
      'QUALIFICATION_MISSING:electrical_license',
    );
  });

  it('licence from another jurisdiction does not count', () => {
    const k = mkActor('k', ['electrical_engineer'], {
      qualifications: [
        { kind: 'electrical_license', issuer: 'x', jurisdiction: 'DE', validUntil: '2030-01-01' },
      ],
    });
    expect(effectiveRoles(k, ctx)).toEqual([]);
  });

  it('unverified identity disables every role except contributor', () => {
    const a = mkActor('a', ['contributor', 'shareholder', 'treasurer'], {
      identityVerified: false,
    });
    expect(effectiveRoles(a, ctx)).toEqual(['contributor']);
    expect(roleIneffectiveReason(a, 'treasurer', ctx)).toBe('IDENTITY_UNVERIFIED');
    expect(roleIneffectiveReason(a, 'auditor', ctx)).toBe('ROLE_NOT_HELD');
  });

  it('reports RBAC_ROLE_NOT_EFFECTIVE when the role is held but not effective', () => {
    const t = mkActor('t', ['treasurer'], { identityVerified: false });
    const d = evaluate({
      subject: t,
      action: 'milestone.release',
      resource: { kind: 'none' },
      env: env(),
    });
    expect(d.reasons).toContain('RBAC_ROLE_NOT_EFFECTIVE');
  });
});
