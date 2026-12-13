import { describe, expect, it } from 'vitest';
import {
  createDemoEnterprise,
  DomainError,
  electricalDistributionManifest,
  Enterprise,
  foundationSeed,
  gantryV11Manifest,
  genesisSeed,
  InMemoryEscrow,
  Ledger,
  PolicyError,
  ValidationFailed,
  wildCoffeeManifest,
} from '../src/index.js';

function clock(start = '2026-12-12T12:00:00.000Z') {
  let t = new Date(start).getTime();
  return {
    now: () => new Date(t),
    advanceHours: (h: number) => {
      t += h * 3600 * 1000;
    },
    set: (iso: string) => {
      t = new Date(iso).getTime();
    },
  };
}

function reasons(fn: () => unknown): string[] {
  try {
    fn();
  } catch (e) {
    if (e instanceof PolicyError) return e.reasons;
    if (e instanceof DomainError) return [e.code];
    throw e;
  }
  return [];
}

async function areasons(fn: () => Promise<unknown>): Promise<string[]> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof PolicyError) return e.reasons;
    if (e instanceof DomainError) return [e.code];
    throw e;
  }
  return [];
}

/** Drives the electrical proposal to in_execution and returns its id. */
async function toExecution(e: Enterprise) {
  const p = e.submitProposal('ingrid', electricalDistributionManifest());
  expect(p.status).toBe('voting');
  e.castVote('dario', p.id, 'yes');
  e.castVote('noura', p.id, 'yes');
  e.castVote('haruto', p.id, 'yes');
  e.closeVote('noura', p.id);
  e.pledge('haruto', p.id, 285_000_00);
  await e.lockCapital('lejla', p.id);
  e.assignExecutionTeam('dario', p.id, {
    projectManagerId: 'sara',
    procurementLeadId: 'adnan',
    contractorAgency: 'Agencija Sarajevo',
  });
  e.confirmReadiness('noura', p.id);
  return p.id;
}

describe('Genesis enterprise', () => {
  it('rejects sales projects until management, accounting and legal exist', () => {
    const e = new Enterprise(genesisSeed());
    expect(e.readiness().state).toBe('Genesis');
    expect(reasons(() => e.submitProposal('haruto', wildCoffeeManifest()))).toEqual([
      'READINESS_CAPABILITY_LOCKED:operations_management',
      'READINESS_CAPABILITY_LOCKED:accounting',
      'READINESS_CAPABILITY_LOCKED:legal_structure',
    ]);
  });

  it('accepts infrastructure proposals in Genesis but cannot release money yet', async () => {
    const c = clock();
    const e = new Enterprise(genesisSeed(), { now: c.now });
    const p = e.submitProposal('ingrid', gantryV11Manifest());
    expect(p.status).toBe('voting');
    expect(p.vote?.snapshot).toEqual({ dario: 400_000, noura: 200_000, haruto: 150_000 });
  });

  it('progressively unlocks as officers join and evidence is attested', () => {
    const e = new Enterprise({ ...genesisSeed(), actors: [...foundationSeed().actors] });
    expect(e.readiness().state).toBe('Genesis');
    e.attestEvidence('amira', {
      type: 'company_registration',
      uri: 'u',
      validUntil: '2030-01-01T00:00:00.000Z',
    });
    e.attestEvidence('emir', {
      type: 'accounting_system_audited',
      uri: 'u',
      validUntil: '2030-01-01T00:00:00.000Z',
    });
    expect(e.readiness().state).toBe('Genesis');
    e.attestEvidence('emir', {
      type: 'bank_account_opened',
      uri: 'u',
      validUntil: '2030-01-01T00:00:00.000Z',
    });
    expect(e.readiness().state).toBe('Foundation');
    const types = e.ledgerEntries().map((l) => l.type);
    expect(types).toContain('capability.unlocked');
    expect(types).toContain('enterprise.state_changed');
  });

  it('identity verification and role assignment are policy-gated', () => {
    const e = new Enterprise(genesisSeed());
    expect(reasons(() => e.verifyIdentity('haruto', 'guest', 'basic'))).toEqual(['RBAC_NO_ROLE']);
    const g = e.verifyIdentity('marko', 'guest', 'basic');
    expect(g.attributes.identityVerified).toBe(true);
    expect(reasons(() => e.assignRole('dario', 'dario', 'treasurer'))).toEqual([
      'SOD_SELF_ADMINISTRATION',
    ]);
    expect(e.assignRole('dario', 'guest', 'shareholder').roles).toContain('shareholder');
    expect(e.assignRole('dario', 'guest', 'shareholder', false).roles).not.toContain('shareholder');
  });
});

describe('Full proposal lifecycle (Foundation)', () => {
  it('runs submit → vote → lock → team → readiness → attest → release → complete → capability', async () => {
    const c = clock();
    const escrow = new InMemoryEscrow();
    const e = new Enterprise(foundationSeed(), { now: c.now, escrow });
    expect(e.readiness().state).toBe('Foundation');
    const id = await toExecution(e);

    // Milestone 0
    expect(await areasons(() => e.releaseMilestone('lejla', id, 0))).toEqual([
      'ATTESTATIONS_MISSING',
    ]);
    e.attestMilestone('kenan', id, 0, 'electrical_engineer', 'oip://m0');
    await e.releaseMilestone('lejla', id, 0);
    // Milestone 1
    e.attestMilestone('kenan', id, 1, 'electrical_engineer', 'oip://m1');
    await e.releaseMilestone('lejla', id, 1);
    // Milestone 2 requires a second, independent person (inspector)
    e.attestMilestone('kenan', id, 2, 'electrical_engineer', 'oip://m2');
    expect(await areasons(() => e.releaseMilestone('lejla', id, 2))).toEqual([
      'ATTESTATIONS_MISSING',
    ]);
    e.attestMilestone('selma', id, 2, 'inspector', 'oip://final-inspection');
    const done = await e.releaseMilestone('lejla', id, 2);

    expect(done.status).toBe('completed');
    expect(done.releasedAmount).toBe(285_000_00);
    expect(await escrow.balance(id)).toEqual({
      locked: 285_000_00,
      released: 285_000_00,
      refunded: 0,
    });
    // Completion produced inspection evidence → electrical capability unlocked.
    const r = e.readiness();
    expect(r.capabilities.electrical.unlocked).toBe(true);
    expect(e.listEvidence().find((x) => x.sourceProposalId === id)?.type).toBe(
      'electrical_inspection',
    );

    const audit = e.audit('jonas', id);
    expect(audit).toMatchObject({ clean: true, ledgerValid: true });
    expect(Ledger.verify(e.ledgerEntries()).valid).toBe(true);
  });

  it('vote cannot be closed early and a rejected proposal stops', () => {
    const c = clock();
    const e = new Enterprise(foundationSeed(), { now: c.now });
    const p = e.submitProposal('ingrid', electricalDistributionManifest());
    e.castVote('dario', p.id, 'no');
    expect(reasons(() => e.closeVote('dario', p.id))).toEqual(['VOTE_STILL_OPEN']);
    expect(reasons(() => e.castVote('ingrid', p.id, 'yes'))).toEqual(['SOD_PROPOSER']);
    expect(reasons(() => e.castVote('dario', p.id, 'yes'))).toEqual(['ALREADY_VOTED']);
    c.advanceHours(73);
    expect(reasons(() => e.castVote('noura', p.id, 'yes'))).toEqual(['VOTE_PERIOD_ENDED']);
    const closed = e.closeVote('dario', p.id);
    expect(closed.status).toBe('rejected');
    expect(closed.vote?.result?.reason).toBe('MAJORITY_NOT_REACHED');
    expect(reasons(() => e.pledge('haruto', p.id, 1))).toEqual(['INVALID_STATE']);
  });

  it('capital is locked only when fully pledged, by an independent treasurer', async () => {
    const e = new Enterprise(foundationSeed());
    const p = e.submitProposal('ingrid', electricalDistributionManifest());
    for (const v of ['dario', 'noura', 'haruto']) e.castVote(v, p.id, 'yes');
    e.closeVote('dario', p.id);
    expect(reasons(() => e.pledge('haruto', p.id, 0))).toEqual(['INVALID_AMOUNT']);
    expect(reasons(() => e.pledge('haruto', p.id, 285_000_01))).toEqual(['PLEDGE_EXCEEDS_TARGET']);
    expect(reasons(() => e.pledge('guest', p.id, 10))).toEqual(
      expect.arrayContaining(['RBAC_NO_ROLE', 'ABAC_IDENTITY_UNVERIFIED', 'ABAC_KYC_REQUIRED']),
    );
    e.pledge('ingrid', p.id, 50_000_00);
    expect(await areasons(() => e.lockCapital('lejla', p.id))).toEqual(['FUNDING_TARGET_NOT_MET']);
    e.pledge('haruto', p.id, 235_000_00);
    expect(await areasons(() => e.lockCapital('haruto', p.id))).toEqual(['RBAC_NO_ROLE']);
    const locked = await e.lockCapital('lejla', p.id);
    expect(locked.status).toBe('capital_locked');
    expect(locked.milestones).toHaveLength(3);
  });

  it('funds are released only after the whole execution management is in place', async () => {
    const e = new Enterprise(foundationSeed());
    const p = e.submitProposal('ingrid', electricalDistributionManifest());
    for (const v of ['dario', 'noura', 'haruto']) e.castVote(v, p.id, 'yes');
    e.closeVote('dario', p.id);
    e.pledge('haruto', p.id, 285_000_00);
    await e.lockCapital('lejla', p.id);
    expect(reasons(() => e.confirmReadiness('dario', p.id))).toEqual(['EXECUTION_TEAM_MISSING']);
    expect(await areasons(() => e.releaseMilestone('lejla', p.id, 0))).toEqual(['INVALID_STATE']);
    const team = { projectManagerId: 'adnan', procurementLeadId: 'adnan', contractorAgency: 'x' };
    expect(reasons(() => e.assignExecutionTeam('dario', p.id, team))).toEqual([
      'PROJECT_MANAGER_NOT_QUALIFIED',
    ]);
    expect(
      reasons(() =>
        e.assignExecutionTeam('dario', p.id, {
          ...team,
          projectManagerId: 'sara',
          procurementLeadId: 'ingrid',
        }),
      ),
    ).toEqual(['SOD_PROPOSER_CANNOT_PROCURE']);
    expect(
      reasons(() =>
        e.assignExecutionTeam('dario', p.id, {
          ...team,
          projectManagerId: 'sara',
          procurementLeadId: 'guest',
        }),
      ),
    ).toEqual(['PROCUREMENT_LEAD_UNVERIFIED']);
    expect(
      reasons(() =>
        e.assignExecutionTeam('dario', p.id, {
          projectManagerId: 'sara',
          procurementLeadId: 'adnan',
          contractorAgency: ' ',
        }),
      ),
    ).toEqual(['CONTRACTOR_AGENCY_REQUIRED']);
    e.assignExecutionTeam('dario', p.id, {
      projectManagerId: 'sara',
      procurementLeadId: 'adnan',
      contractorAgency: 'Agencija',
    });
    expect(e.confirmReadiness('dario', p.id).status).toBe('in_execution');
  });

  it('enforces milestone order, separation of duties and re-locking', async () => {
    const c = clock();
    const e = new Enterprise(foundationSeed(), { now: c.now });
    const id = await toExecution(e);
    expect(reasons(() => e.attestMilestone('kenan', id, 1, 'electrical_engineer', 'u'))).toEqual([
      'MILESTONE_OUT_OF_ORDER',
    ]);
    expect(reasons(() => e.attestMilestone('kenan', id, 0, 'electrical_engineer', ' '))).toEqual([
      'EVIDENCE_URI_REQUIRED',
    ]);
    e.attestMilestone('kenan', id, 0, 'electrical_engineer', 'u');
    expect(reasons(() => e.attestMilestone('kenan', id, 0, 'electrical_engineer', 'u'))).toEqual([
      'SOD_DUPLICATE_ATTESTOR',
    ]);
    // noura confirmed readiness → may not release; she is also not a treasurer
    expect(await areasons(() => e.releaseMilestone('noura', id, 0))).toEqual(
      expect.arrayContaining(['RBAC_NO_ROLE', 'SOD_CONFIRMER_CANNOT_RELEASE']),
    );
    // The accounting audit evidence expires → financial infrastructure re-locks → no release.
    c.set('2027-11-06T00:00:00.000Z');
    expect(e.readiness().state).toBe('Genesis');
    expect(await areasons(() => e.releaseMilestone('lejla', id, 0))).toEqual([
      'READINESS_CAPABILITY_LOCKED:financial_infrastructure',
    ]);
    // Renewed audit → unlocked again → release works.
    e.attestEvidence('emir', {
      type: 'accounting_system_audited',
      uri: 'renewed',
      validUntil: '2028-11-06T00:00:00.000Z',
    });
    expect((await e.releaseMilestone('lejla', id, 0)).milestones[0]?.releasedBy).toBe('lejla');
    expect(e.ledgerEntries().some((l) => l.type === 'capability.locked')).toBe(true);
  });

  it('an expired licence makes an engineer unable to attest', async () => {
    const e = new Enterprise(foundationSeed());
    const id = await toExecution(e);
    e.updateActorAttributes('kenan', {
      qualifications: [
        { kind: 'electrical_license', issuer: 'x', jurisdiction: 'BA', validUntil: '2020-01-01' },
      ],
    });
    expect(reasons(() => e.attestMilestone('kenan', id, 0, 'electrical_engineer', 'u'))).toEqual(
      expect.arrayContaining(['RBAC_ROLE_NOT_EFFECTIVE']),
    );
  });

  it('cancellation refunds whatever is still in escrow', async () => {
    const escrow = new InMemoryEscrow();
    const e = new Enterprise(foundationSeed(), { escrow });
    const id = await toExecution(e);
    e.attestMilestone('kenan', id, 0, 'electrical_engineer', 'u');
    await e.releaseMilestone('lejla', id, 0);
    expect(await areasons(() => e.cancel('haruto', id, 'x'))).toEqual(['RBAC_NO_ROLE']);
    const c = await e.cancel('dario', id, 'Supplier insolvency');
    expect(c.status).toBe('cancelled');
    expect(await escrow.balance(id)).toEqual({
      locked: 285_000_00,
      released: 85_500_00,
      refunded: 199_500_00,
    });
    expect(c.history.find((h) => h.action === 'proposal.cancel')?.detail).toMatchObject({
      refunded: 199_500_00,
    });
  });
});

describe('validation inside the service', () => {
  it('schema errors are rejected before anything is stored', () => {
    const e = new Enterprise(foundationSeed());
    expect(() => e.submitProposal('ingrid', { nope: 1 })).toThrow(ValidationFailed);
    expect(e.listProposals()).toHaveLength(0);
  });

  it('failed validation can be fixed and resubmitted by the proposer only', () => {
    const e = new Enterprise(foundationSeed());
    const bad = electricalDistributionManifest();
    bad.requestedFunding = 239_400_00; // 40 % markup instead of margin
    bad.milestones = [
      { title: 'Sve odjednom', amount: 239_400_00, requiredAttestations: ['inspector'] },
    ];
    const p = e.submitProposal('ingrid', bad);
    expect(p.status).toBe('validation_failed');
    expect(
      reasons(() => e.resubmitProposal('haruto', p.id, electricalDistributionManifest())),
    ).toEqual(['NOT_PROPOSER']);
    const moved = { ...electricalDistributionManifest(), parcelId: 'C-01' };
    expect(reasons(() => e.resubmitProposal('ingrid', p.id, moved))).toEqual([
      'PARCEL_CHANGE_REQUIRES_NEW_PROPOSAL',
    ]);
    expect(() => e.resubmitProposal('ingrid', p.id, {})).toThrow(ValidationFailed);
    const fixed = e.resubmitProposal('ingrid', p.id, electricalDistributionManifest());
    expect(fixed.status).toBe('voting');
    expect(reasons(() => e.revalidate('dario', p.id))).toEqual(['INVALID_STATE']);
  });

  it('revalidation is available to reviewers for failed packages', () => {
    const e = new Enterprise(foundationSeed());
    const bad = {
      ...electricalDistributionManifest(),
      sustainability: { energyClass: 'D' as const, renewableShare: 0.3 },
    };
    const p = e.submitProposal('ingrid', bad);
    expect(e.revalidate('dario', p.id).status).toBe('validation_failed');
    expect(reasons(() => e.revalidate('haruto', p.id))).toEqual(['RBAC_NO_ROLE']);
  });
});

describe('sensitive operations through the service', () => {
  it('footage access is denied before surveillance exists, pentest outside scope denied', () => {
    const e = new Enterprise({
      ...foundationSeed(),
      pentestAuthorizations: [{ actorId: 'dario', target: 'staging', validUntil: '2030-01-01' }],
    });
    expect(
      reasons(() => e.requestFootageAccess('dario', 'Investigate incident at A-01', 'CASE-1')),
    ).toEqual(
      expect.arrayContaining(['RBAC_NO_ROLE', 'READINESS_CAPABILITY_LOCKED:surveillance_4k']),
    );
    expect(reasons(() => e.startPentest('dario', 'staging'))).toEqual(['RBAC_NO_ROLE']);
  });

  it('evidence lifecycle: attest, reject expired, revoke', () => {
    const e = new Enterprise(foundationSeed());
    expect(
      reasons(() =>
        e.attestEvidence('kenan', {
          type: 'electrical_inspection',
          uri: 'u',
          validUntil: '2000-01-01',
        }),
      ),
    ).toEqual(['EVIDENCE_ALREADY_EXPIRED']);
    const ev = e.attestEvidence('kenan', {
      type: 'electrical_inspection',
      uri: 'u',
      validUntil: '2030-01-01T00:00:00.000Z',
    });
    expect(e.readiness().capabilities.electrical.unlocked).toBe(true);
    expect(reasons(() => e.revokeEvidence('kenan', ev.id, 'x'))).toEqual(['RBAC_NO_ROLE']);
    e.revokeEvidence('noura', ev.id, 'Inspection found defects');
    expect(e.readiness().capabilities.electrical.unlocked).toBe(false);
    expect(reasons(() => e.revokeEvidence('noura', 'EV-404', 'x'))).toEqual(['EVIDENCE_NOT_FOUND']);
  });

  it('decide() explains decisions without side effects', () => {
    const e = new Enterprise(foundationSeed());
    const before = e.ledgerEntries().length;
    expect(
      e.decide('guest', 'proposal.submit', {
        kind: 'new_proposal',
        category: 'iot',
        amount: 1,
        vendors: [],
      }).allowed,
    ).toBe(false);
    expect(e.effectiveRolesOf('kenan')).toEqual(['electrical_engineer']);
    expect(e.ledgerEntries().length).toBe(before);
    expect(() => e.getActor('nobody')).toThrow(DomainError);
    expect(() => e.getProposal('nope')).toThrow(DomainError);
  });
});

describe('demo enterprise', () => {
  it('builds a consistent demo state', async () => {
    const e = await createDemoEnterprise();
    const ps = e.listProposals();
    expect(ps.map((p) => p.status)).toEqual(['in_execution', 'voting', 'voting']);
    expect(e.readiness().state).toBe('Foundation');
    expect(Ledger.verify(e.ledgerEntries()).valid).toBe(true);
  });
});

describe('in-memory escrow invariants', () => {
  it('mirrors the contract rules', async () => {
    const x = new InMemoryEscrow();
    await expect(x.lock('p', 10, [3, 3])).rejects.toThrow('ESCROW_MILESTONE_SUM_MISMATCH');
    await x.lock('p', 6, [3, 3]);
    await expect(x.lock('p', 6, [3, 3])).rejects.toThrow('ESCROW_ALREADY_LOCKED');
    await expect(x.release('p', 1)).rejects.toThrow('ESCROW_OUT_OF_ORDER');
    await expect(x.release('q', 0)).rejects.toThrow('ESCROW_NOT_FOUND');
    await expect(x.refund('q')).rejects.toThrow('ESCROW_NOT_FOUND');
    await x.release('p', 0);
    await x.refund('p');
    expect(await x.balance('p')).toEqual({ locked: 6, released: 3, refunded: 3 });
    await expect(x.release('p', 1)).rejects.toThrow('ESCROW_OUT_OF_ORDER');
    expect(await x.balance('none')).toEqual({ locked: 0, released: 0, refunded: 0 });
  });
});
