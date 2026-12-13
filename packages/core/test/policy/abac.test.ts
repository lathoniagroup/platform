import { describe, expect, it } from 'vitest';
import { describeRules, enforce, evaluate, PolicyError, RULES } from '../../src/index.js';
import type { CapabilityId, PolicyResource } from '../../src/index.js';
import { env, licensed, mkActor, mkProposal, NOW, PAST } from '../helpers.js';

const FOUNDATION: CapabilityId[] = ['legal_structure', 'accounting', 'financial_infrastructure'];

describe('ABAC: identity, sanctions, KYC', () => {
  const p = mkProposal({ status: 'voting' });
  const res: PolicyResource = { kind: 'proposal', proposal: p };

  it('unverified identity cannot submit', () => {
    const d = evaluate({
      subject: mkActor('g', ['contributor'], { identityVerified: false }),
      action: 'proposal.submit',
      resource: { kind: 'new_proposal', category: 'iot', amount: 1, vendors: [] },
      env: env(),
    });
    expect(d.reasons).toEqual(['ABAC_IDENTITY_UNVERIFIED']);
  });

  it('blocked jurisdiction and unscreened subjects are denied', () => {
    const d = evaluate({
      subject: mkActor('s', ['shareholder'], {
        jurisdiction: 'KP',
        sanctionsScreened: false,
        shares: 10,
      }),
      action: 'proposal.vote',
      resource: res,
      env: env(),
    });
    expect(d.reasons).toEqual(
      expect.arrayContaining(['ABAC_SANCTIONS_NOT_SCREENED', 'ABAC_JURISDICTION_BLOCKED']),
    );
  });

  it('voting requires KYC', () => {
    const d = evaluate({
      subject: mkActor('s', ['shareholder'], { kycLevel: 'none', shares: 10 }),
      action: 'proposal.vote',
      resource: res,
      env: env(),
    });
    expect(d.reasons).toContain('ABAC_KYC_REQUIRED');
  });

  it('high-value pledges need enhanced KYC', () => {
    const basic = mkActor('h', ['investor'], { kycLevel: 'basic' });
    const big = evaluate({
      subject: basic,
      action: 'proposal.pledge',
      resource: { kind: 'proposal', proposal: p, amount: 100_000_00 },
      env: env(),
    });
    expect(big.reasons).toEqual(['ABAC_KYC_ENHANCED_REQUIRED']);
    const small = evaluate({
      subject: basic,
      action: 'proposal.pledge',
      resource: { kind: 'proposal', proposal: p, amount: 99_999_99 },
      env: env(),
    });
    expect(small.allowed).toBe(true);
  });

  it('pledging without any KYC is denied', () => {
    const d = evaluate({
      subject: mkActor('h', ['investor'], { kycLevel: 'none' }),
      action: 'proposal.pledge',
      resource: { kind: 'proposal', proposal: p, amount: 1 },
      env: env(),
    });
    expect(d.reasons).toContain('ABAC_KYC_REQUIRED');
  });
});

describe('ABAC: conflict of interest', () => {
  it('declared interest in the proposal blocks voting', () => {
    const p = mkProposal({ status: 'voting' });
    const d = evaluate({
      subject: mkActor('s', ['shareholder'], { declaredInterests: [p.id], shares: 5 }),
      action: 'proposal.vote',
      resource: { kind: 'proposal', proposal: p },
      env: env(),
    });
    expect(d.reasons).toEqual(['ABAC_CONFLICT_OF_INTEREST']);
  });

  it('interest in a vendor of the proposal blocks attestation', () => {
    const p = mkProposal();
    const k = licensed('k', 'electrical_engineer', 'electrical_license', {
      declaredInterests: ['vendor-elektro-bih'],
    });
    const d = evaluate({
      subject: k,
      action: 'milestone.attest',
      resource: {
        kind: 'proposal',
        proposal: p,
        milestoneIndex: 0,
        attestationRole: 'electrical_engineer',
      },
      env: env(FOUNDATION),
    });
    expect(d.reasons).toEqual(['ABAC_CONFLICT_OF_INTEREST']);
  });
});

describe('Separation of duties', () => {
  it('proposer cannot vote, attest, release, audit or confirm on their own proposal', () => {
    const p = mkProposal({ proposerId: 'x' });
    const x = mkActor(
      'x',
      ['shareholder', 'treasurer', 'auditor', 'management_board', 'inspector', 'founder'],
      {
        shares: 10,
        kycLevel: 'enhanced',
        qualifications: [
          { kind: 'inspector_license', issuer: 't', jurisdiction: 'BA', validUntil: '2030-01-01' },
          {
            kind: 'audit_certification',
            issuer: 't',
            jurisdiction: 'BA',
            validUntil: '2030-01-01',
          },
        ],
      },
    );
    const actions = [
      'proposal.vote',
      'proposal.audit',
      'proposal.confirm_readiness',
      'proposal.lock_capital',
      'milestone.release',
    ] as const;
    for (const action of actions) {
      const d = evaluate({
        subject: x,
        action,
        resource: { kind: 'proposal', proposal: p, milestoneIndex: 0 },
        env: env(FOUNDATION),
      });
      expect(d.reasons, action).toContain('SOD_PROPOSER');
    }
    const att = evaluate({
      subject: x,
      action: 'milestone.attest',
      resource: { kind: 'proposal', proposal: p, milestoneIndex: 2, attestationRole: 'inspector' },
      env: env(FOUNDATION),
    });
    expect(att.reasons).toEqual(['SOD_PROPOSER']);
  });

  it('attestor of a milestone cannot release it', () => {
    const p = mkProposal();
    p.milestones[0]!.attestations.push({
      role: 'electrical_engineer',
      actorId: 't',
      at: NOW.toISOString(),
      evidenceUri: 'u',
    });
    const t = mkActor('t', ['treasurer'], { kycLevel: 'enhanced' });
    const d = evaluate({
      subject: t,
      action: 'milestone.release',
      resource: { kind: 'proposal', proposal: p, milestoneIndex: 0 },
      env: env(FOUNDATION),
    });
    expect(d.reasons).toEqual(['SOD_ATTESTOR_CANNOT_RELEASE']);
  });

  it('one person cannot give two attestations on one milestone', () => {
    const p = mkProposal();
    p.milestones[2]!.attestations.push({
      role: 'electrical_engineer',
      actorId: 'k',
      at: NOW.toISOString(),
      evidenceUri: 'u',
    });
    const k = mkActor('k', ['electrical_engineer', 'inspector'], {
      qualifications: [
        { kind: 'electrical_license', issuer: 't', jurisdiction: 'BA', validUntil: '2030-01-01' },
        { kind: 'inspector_license', issuer: 't', jurisdiction: 'BA', validUntil: '2030-01-01' },
      ],
    });
    const d = evaluate({
      subject: k,
      action: 'milestone.attest',
      resource: { kind: 'proposal', proposal: p, milestoneIndex: 2, attestationRole: 'inspector' },
      env: env(FOUNDATION),
    });
    expect(d.reasons).toEqual(['SOD_DUPLICATE_ATTESTOR']);
  });

  it('readiness confirmer cannot release', () => {
    const p = mkProposal({ readinessConfirmedBy: 't' });
    const d = evaluate({
      subject: mkActor('t', ['treasurer']),
      action: 'milestone.release',
      resource: { kind: 'proposal', proposal: p, milestoneIndex: 0 },
      env: env(FOUNDATION),
    });
    expect(d.reasons).toEqual(['SOD_CONFIRMER_CANNOT_RELEASE']);
  });

  it('auditor who released funds is not independent', () => {
    const p = mkProposal({
      history: [{ action: 'milestone.release', actorId: 'a', at: NOW.toISOString() }],
    });
    const a = licensed('a', 'auditor', 'audit_certification');
    const d = evaluate({
      subject: a,
      action: 'proposal.audit',
      resource: { kind: 'proposal', proposal: p },
      env: env(),
    });
    expect(d.reasons).toEqual(['SOD_AUDITOR_NOT_INDEPENDENT']);
    const fresh = licensed('b', 'auditor', 'audit_certification');
    expect(
      evaluate({
        subject: fresh,
        action: 'proposal.audit',
        resource: { kind: 'proposal', proposal: p },
        env: env(),
      }).allowed,
    ).toBe(true);
  });

  it('nobody administers themselves', () => {
    const c = mkActor('c', ['compliance_officer', 'management_board']);
    for (const action of ['actor.verify_identity', 'role.assign'] as const) {
      const d = evaluate({
        subject: c,
        action,
        resource: { kind: 'actor', targetActorId: 'c' },
        env: env(),
      });
      expect(d.reasons).toEqual(['SOD_SELF_ADMINISTRATION']);
    }
  });
});

describe('ABAC: attestation and evidence qualifications', () => {
  const p = mkProposal();

  it('attestation must use a role required by the milestone', () => {
    const i = licensed('i', 'inspector', 'inspector_license');
    const d = evaluate({
      subject: i,
      action: 'milestone.attest',
      resource: { kind: 'proposal', proposal: p, milestoneIndex: 0, attestationRole: 'inspector' },
      env: env(),
    });
    expect(d.reasons).toEqual(['ABAC_ATTESTATION_ROLE_NOT_REQUIRED']);
  });

  it('attestation with an expired licence is rejected with the reason', () => {
    const k = mkActor('k', ['electrical_engineer', 'inspector'], {
      qualifications: [
        { kind: 'electrical_license', issuer: 't', jurisdiction: 'BA', validUntil: PAST },
        { kind: 'inspector_license', issuer: 't', jurisdiction: 'BA', validUntil: '2030-01-01' },
      ],
    });
    const d = evaluate({
      subject: k,
      action: 'milestone.attest',
      resource: {
        kind: 'proposal',
        proposal: p,
        milestoneIndex: 0,
        attestationRole: 'electrical_engineer',
      },
      env: env(),
    });
    expect(d.reasons).toEqual([
      'ABAC_ATTESTATION_ROLE_INEFFECTIVE:QUALIFICATION_MISSING:electrical_license',
    ]);
  });

  it('missing attestation role / milestone are rejected', () => {
    const k = licensed('k', 'electrical_engineer', 'electrical_license');
    expect(
      evaluate({
        subject: k,
        action: 'milestone.attest',
        resource: { kind: 'proposal', proposal: p },
        env: env(),
      }).reasons,
    ).toEqual(['ABAC_ATTESTATION_ROLE_UNSPECIFIED']);
    expect(
      evaluate({
        subject: k,
        action: 'milestone.attest',
        resource: {
          kind: 'proposal',
          proposal: p,
          milestoneIndex: 9,
          attestationRole: 'electrical_engineer',
        },
        env: env(),
      }).reasons,
    ).toEqual(['ABAC_MILESTONE_NOT_FOUND']);
  });

  it('evidence types can only be attested by their designated roles', () => {
    const k = licensed('k', 'electrical_engineer', 'electrical_license');
    const ok = evaluate({
      subject: k,
      action: 'evidence.attest',
      resource: { kind: 'evidence', evidenceType: 'electrical_inspection' },
      env: env(),
    });
    expect(ok.allowed).toBe(true);
    const bad = evaluate({
      subject: k,
      action: 'evidence.attest',
      resource: { kind: 'evidence', evidenceType: 'company_registration' },
      env: env(),
    });
    expect(bad.reasons).toEqual(['ABAC_EVIDENCE_ATTESTER_NOT_QUALIFIED']);
    const none = evaluate({
      subject: k,
      action: 'evidence.attest',
      resource: { kind: 'none' },
      env: env(),
    });
    expect(none.reasons).toEqual(['ABAC_EVIDENCE_TYPE_UNSPECIFIED']);
  });
});

describe('Treasury limits', () => {
  it('a treasurer alone cannot release above the limit; a treasurer on the board can', () => {
    const p = mkProposal();
    p.milestones[0]!.amount = 300_000_00;
    const t = mkActor('t', ['treasurer'], { kycLevel: 'enhanced' });
    const r = { kind: 'proposal' as const, proposal: p, milestoneIndex: 0 };
    expect(
      evaluate({ subject: t, action: 'milestone.release', resource: r, env: env(FOUNDATION) })
        .reasons,
    ).toEqual(['ABAC_TREASURY_LIMIT_EXCEEDED']);
    const tb = mkActor('tb', ['treasurer', 'management_board'], { kycLevel: 'enhanced' });
    expect(
      evaluate({ subject: tb, action: 'milestone.release', resource: r, env: env(FOUNDATION) })
        .allowed,
    ).toBe(true);
  });
});

describe('Readiness gating (organizational capabilities)', () => {
  const haruto = mkActor('haruto', ['contributor', 'shareholder']);
  const cafe = {
    kind: 'new_proposal' as const,
    category: 'commercial_hospitality' as const,
    amount: 1,
    vendors: [],
  };

  it('no sales-related project before operations manager, accountant and lawyer', () => {
    const d = evaluate({ subject: haruto, action: 'proposal.submit', resource: cafe, env: env() });
    expect(d.reasons).toEqual([
      'READINESS_CAPABILITY_LOCKED:operations_management',
      'READINESS_CAPABILITY_LOCKED:accounting',
      'READINESS_CAPABILITY_LOCKED:legal_structure',
    ]);
    const ok = evaluate({
      subject: haruto,
      action: 'proposal.submit',
      resource: cafe,
      env: env(['operations_management', 'accounting', 'legal_structure']),
    });
    expect(ok.allowed).toBe(true);
  });

  it('equipment, IT, AI and IoT proposals are allowed in Genesis', () => {
    for (const category of [
      'infrastructure_equipment',
      'it_infrastructure',
      'ai_innovation',
      'iot',
    ] as const) {
      const d = evaluate({
        subject: haruto,
        action: 'proposal.submit',
        resource: { kind: 'new_proposal', category, amount: 1, vendors: [] },
        env: env(),
      });
      expect(d.allowed, category).toBe(true);
    }
  });

  it('surveillance projects can only be proposed by a verified board member', () => {
    const res = {
      kind: 'new_proposal' as const,
      category: 'surveillance' as const,
      amount: 1,
      vendors: [],
    };
    expect(
      evaluate({ subject: haruto, action: 'proposal.submit', resource: res, env: env() }).reasons,
    ).toEqual(['ABAC_BOARD_MEMBER_REQUIRED']);
    const board = mkActor('b', ['management_board']);
    expect(
      evaluate({ subject: board, action: 'proposal.submit', resource: res, env: env() }).allowed,
    ).toBe(true);
    const unverifiedBoard = mkActor('u', ['management_board'], { identityVerified: false });
    expect(
      evaluate({ subject: unverifiedBoard, action: 'proposal.submit', resource: res, env: env() })
        .allowed,
    ).toBe(false);
  });

  it('releases stop when a required capability re-locks', () => {
    const p = mkProposal();
    const t = mkActor('t', ['treasurer']);
    const r = { kind: 'proposal' as const, proposal: p, milestoneIndex: 0 };
    expect(
      evaluate({ subject: t, action: 'milestone.release', resource: r, env: env(FOUNDATION) })
        .allowed,
    ).toBe(true);
    expect(
      evaluate({
        subject: t,
        action: 'milestone.release',
        resource: r,
        env: env(['legal_structure']),
      }).reasons,
    ).toEqual(['READINESS_CAPABILITY_LOCKED:financial_infrastructure']);
  });

  it('missing new_proposal resource is denied', () => {
    expect(
      evaluate({
        subject: haruto,
        action: 'proposal.submit',
        resource: { kind: 'none' },
        env: env(),
      }).reasons,
    ).toEqual(['READINESS_CATEGORY_UNSPECIFIED']);
  });
});

describe('Sensitive operations', () => {
  const sec = licensed('s', 'security_officer', 'security_certification');

  it('footage needs surveillance live, a purpose, a case and ethics', () => {
    const okRes = {
      kind: 'surveillance' as const,
      purpose: 'Investigate reported theft at A-01',
      caseId: 'CASE-1',
    };
    expect(
      evaluate({
        subject: sec,
        action: 'surveillance.footage.view',
        resource: okRes,
        env: env(['surveillance_4k']),
      }).allowed,
    ).toBe(true);
    expect(
      evaluate({ subject: sec, action: 'surveillance.footage.view', resource: okRes, env: env() })
        .reasons,
    ).toEqual(['READINESS_CAPABILITY_LOCKED:surveillance_4k']);
    expect(
      evaluate({
        subject: sec,
        action: 'surveillance.footage.view',
        resource: { kind: 'surveillance', purpose: 'look' },
        env: env(['surveillance_4k']),
      }).reasons,
    ).toEqual(['ABAC_PURPOSE_AND_CASE_REQUIRED']);
    const noEthics = licensed('n', 'security_officer', 'security_certification', {
      ethicsAttested: false,
    });
    expect(
      evaluate({
        subject: noEthics,
        action: 'surveillance.footage.view',
        resource: okRes,
        env: env(['surveillance_4k']),
      }).reasons,
    ).toEqual(['ABAC_ETHICS_NOT_ATTESTED']);
  });

  it('pentests only inside a current written scope for that tester', () => {
    const pt = licensed('pt', 'pentester', 'pentest_certification');
    const authorizations = [
      { actorId: 'pt', target: 'staging.api', validUntil: '2030-01-01' },
      { actorId: 'pt', target: 'old.api', validUntil: PAST },
    ];
    const run = (target: string) =>
      evaluate({
        subject: pt,
        action: 'security.pentest.run',
        resource: { kind: 'pentest', target, authorizations },
        env: env(),
      });
    expect(run('staging.api').allowed).toBe(true);
    expect(run('prod.api').reasons).toEqual(['ABAC_PENTEST_OUT_OF_SCOPE']);
    expect(run('old.api').reasons).toEqual(['ABAC_PENTEST_OUT_OF_SCOPE']);
    expect(
      evaluate({
        subject: pt,
        action: 'security.pentest.run',
        resource: { kind: 'none' },
        env: env(),
      }).reasons,
    ).toEqual(['ABAC_PENTEST_SCOPE_REQUIRED']);
  });
});

describe('engine plumbing', () => {
  it('enforce throws a PolicyError carrying every reason', () => {
    const g = mkActor('g', ['contributor'], { identityVerified: false, sanctionsScreened: false });
    try {
      enforce({
        subject: g,
        action: 'proposal.submit',
        resource: { kind: 'new_proposal', category: 'iot', amount: 1, vendors: [] },
        env: env(),
      });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(PolicyError);
      expect((e as PolicyError).reasons).toEqual([
        'ABAC_IDENTITY_UNVERIFIED',
        'ABAC_SANCTIONS_NOT_SCREENED',
      ]);
    }
  });

  it('every rule is documented and ids are unique', () => {
    const ids = RULES.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of describeRules()) expect(r.description.length).toBeGreaterThan(20);
  });

  it('decisions list the evaluated rules for audit', () => {
    const d = evaluate({
      subject: mkActor('a', []),
      action: 'ledger.read',
      resource: { kind: 'none' },
      env: env(),
    });
    expect(d.evaluatedRules).toEqual(['rbac']);
  });
});
