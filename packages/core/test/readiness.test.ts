import { describe, expect, it } from 'vitest';
import {
  CAPABILITIES,
  computeReadiness,
  diffReadiness,
  foundationActors,
  foundationEvidence,
  genesisActors,
  STATE_REQUIREMENTS,
  ENTERPRISE_STATES,
  unlockedSet,
  type Evidence,
} from '../src/index.js';
import { NOW } from './helpers.js';

const base = { now: NOW, siteJurisdiction: 'BA' };

function ev(type: Evidence['type'], validUntil = '2030-01-01T00:00:00.000Z'): Evidence {
  return { id: type, type, attestedBy: 'x', issuedAt: NOW.toISOString(), validUntil, uri: 'u' };
}

describe('capability graph', () => {
  it('is acyclic and every dependency exists', () => {
    const ids = new Set(CAPABILITIES.map((c) => c.id));
    for (const c of CAPABILITIES)
      for (const d of c.requires.capabilities ?? []) expect(ids.has(d)).toBe(true);
    expect(() => computeReadiness({ ...base, actors: [], evidence: [] })).not.toThrow();
  });

  it('every state requirement refers to a capability', () => {
    const ids = new Set(CAPABILITIES.map((c) => c.id));
    for (const s of ENTERPRISE_STATES)
      for (const c of STATE_REQUIREMENTS[s]) expect(ids.has(c)).toBe(true);
  });
});

describe('readiness engine', () => {
  it('a fresh company is in Genesis with Foundation next', () => {
    const r = computeReadiness({ ...base, actors: genesisActors(), evidence: [] });
    expect(r.state).toBe('Genesis');
    expect(r.nextState?.state).toBe('Foundation');
    expect(r.nextState?.missing).toEqual([
      'legal_structure',
      'accounting',
      'financial_infrastructure',
    ]);
    expect(r.capabilities.legal_structure.missing).toEqual([
      'role:lawyer(0/1)',
      'evidence:company_registration',
    ]);
  });

  it('lawyer + accountant + treasurer + auditor + evidence reaches Foundation', () => {
    const r = computeReadiness({
      ...base,
      actors: [...genesisActors(), ...foundationActors()],
      evidence: foundationEvidence(),
    });
    expect(r.state).toBe('Foundation');
    expect(r.capabilities.operations_management.unlocked).toBe(true);
    expect(r.nextState?.state).toBe('Infrastructure');
    expect(unlockedSet(r).has('financial_infrastructure')).toBe(true);
  });

  it('re-locks when evidence expires, and the state falls back', () => {
    const evidence = foundationEvidence();
    const before = computeReadiness({
      ...base,
      actors: [...genesisActors(), ...foundationActors()],
      evidence,
    });
    const later = new Date('2028-01-01T00:00:00.000Z'); // accounting audit expired 2027-11-05
    const after = computeReadiness({
      ...base,
      now: later,
      actors: [...genesisActors(), ...foundationActors()],
      evidence,
    });
    expect(after.state).toBe('Genesis');
    expect(after.capabilities.accounting.missing).toEqual(['evidence:accounting_system_audited']);
    expect(after.capabilities.financial_infrastructure.missing).toContain('capability:accounting');
    const diff = diffReadiness(before, after);
    expect(diff.stateChanged).toBe(true);
    expect(diff.changes.map((c) => c.capability)).toEqual(
      expect.arrayContaining(['accounting', 'financial_infrastructure']),
    );
  });

  it('revoked evidence does not count', () => {
    const evidence = foundationEvidence().map((e) =>
      e.type === 'company_registration' ? { ...e, revoked: true } : e,
    );
    const r = computeReadiness({
      ...base,
      actors: [...genesisActors(), ...foundationActors()],
      evidence,
    });
    expect(r.capabilities.legal_structure.unlocked).toBe(false);
  });

  it('people who are not sanctions-screened never count', () => {
    const actors = foundationActors().map((a) =>
      a.id === 'amira' ? { ...a, attributes: { ...a.attributes, sanctionsScreened: false } } : a,
    );
    const r = computeReadiness({
      ...base,
      actors: [...genesisActors(), ...actors],
      evidence: foundationEvidence(),
    });
    expect(r.capabilities.legal_structure.missing).toEqual(['role:lawyer(0/1)']);
  });

  it('surveillance needs a verified board member, security officer, network, cyber and a privacy assessment', () => {
    const r = computeReadiness({
      ...base,
      actors: genesisActors(),
      evidence: [ev('surveillance_commissioning')],
    });
    expect(r.capabilities.surveillance_4k.missing).toEqual([
      'role:security_officer(0/1)',
      'capability:network',
      'capability:cybersecurity',
      'capability:electrical',
      'evidence:privacy_impact_assessment',
    ]);
  });

  it('reaches Expansion when everything is in place', () => {
    const lic = (kind: string) => [
      { kind, issuer: 't', jurisdiction: 'BA', validUntil: '2030-01-01' },
    ];
    const extra = [
      ['plumber', 'plumbing_engineer', 'plumbing_license'],
      ['fire', 'fire_safety_engineer', 'fire_safety_license'],
      ['net', 'network_engineer', 'network_certification'],
      ['tree', 'arborist', 'arborist_certification'],
      ['sec', 'security_officer', 'security_certification'],
    ].map(([id, role, kind]) => ({
      id: id!,
      displayName: id!,
      roles: [role as never],
      attributes: {
        identityVerified: true,
        kycLevel: 'basic' as const,
        jurisdiction: 'BA',
        sanctionsScreened: true,
        ethicsAttested: true,
        qualifications: lic(kind!) as never,
        shares: 0,
        declaredInterests: [],
      },
    }));
    const all: Evidence['type'][] = [
      'electrical_inspection',
      'plumbing_inspection',
      'network_commissioning',
      'vegetation_establishment_report',
      'fire_system_inspection',
      'penetration_test_report',
      'surveillance_commissioning',
      'privacy_impact_assessment',
      'machine_safety_certificate',
      'business_license',
      'audited_annual_report',
    ];
    const r = computeReadiness({
      ...base,
      actors: [...genesisActors(), ...foundationActors(), ...extra],
      evidence: [...foundationEvidence(), ...all.map((t) => ev(t))],
    });
    expect(r.state).toBe('Expansion');
    expect(r.nextState).toBeUndefined();
  });
});
