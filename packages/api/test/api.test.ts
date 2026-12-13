import { beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createDemoEnterprise, wildCoffeeManifest, type Proposal } from '@oip/core';
import { ACTOR_HEADER, buildApp } from '../src/app.js';

const NOW = new Date('2026-12-12T12:00:00Z');

let app: FastifyInstance;
let ids: { electrical: string; gantry: string; cafe: string };

const as = (actor: string) => ({ [ACTOR_HEADER]: actor });

async function post(url: string, actor: string | undefined, payload?: unknown) {
  return app.inject({
    method: 'POST',
    url,
    ...(actor ? { headers: as(actor) } : {}),
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
}

beforeEach(async () => {
  const enterprise = await createDemoEnterprise({ now: () => NOW });
  app = await buildApp({ enterprise, now: () => NOW });
  const list = enterprise.listProposals();
  const by = (c: string) => (list.find((p) => p.manifest.category === c) as Proposal).id;
  ids = {
    electrical: by('electrical'),
    gantry: by('robotics'),
    cafe: by('commercial_hospitality'),
  };
});

describe('reads', () => {
  it('reports health with a valid ledger', async () => {
    const r = await app.inject('/health');
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ ok: true, ledgerValid: true });
  });

  it('serves the site, parcel rules, catalog, readiness and rules', async () => {
    expect((await app.inject('/api/parcels')).json()).toHaveLength(9);
    const rules = (await app.inject('/api/parcels/A-01')).json();
    expect(rules.finance.grossMarginRate).toBe(0.4);
    expect((await app.inject('/api/parcels/Z-99')).statusCode).toBe(404);
    expect((await app.inject('/api/site')).json().heightM).toBe(13);
    expect((await app.inject('/api/catalog')).json().length).toBeGreaterThan(5);
    expect((await app.inject('/api/readiness')).json().state).toBe('Foundation');
    expect((await app.inject('/api/policy/rules')).json().length).toBeGreaterThan(10);
  });

  it('lists proposals with funding summary and returns details with the 40 % margin plan', async () => {
    const list = (await app.inject('/api/proposals')).json();
    expect(list).toHaveLength(3);
    const d = (await app.inject(`/api/proposals/${ids.electrical}`)).json();
    expect(d.funding.effectiveMargin).toBeGreaterThanOrEqual(0.4);
    expect((await app.inject('/api/proposals/OIP-X-1')).statusCode).toBe(404);
  });

  it('keeps KYC and nationality private except to the person and compliance', async () => {
    const pub = (await app.inject('/api/actors/haruto')).json();
    expect(pub.attributes).toBeUndefined();
    expect(pub.effectiveRoles).toContain('shareholder');
    const self = (await app.inject({ url: '/api/actors/haruto', headers: as('haruto') })).json();
    expect(self.attributes.jurisdiction).toBe('JP');
    const compliance = (
      await app.inject({ url: '/api/actors/haruto', headers: as('marko') })
    ).json();
    expect(compliance.attributes).toBeDefined();
    const other = (await app.inject({ url: '/api/actors/haruto', headers: as('ingrid') })).json();
    expect(other.attributes).toBeUndefined();
    expect(
      (await app.inject('/api/actors')).json().every((a: object) => !('attributes' in a)),
    ).toBe(true);
  });

  it('requires a known actor for /api/me', async () => {
    expect((await app.inject('/api/me')).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/me', headers: as('nobody') })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/me', headers: as('dario') })).json().id).toBe('dario');
  });

  it('exposes a verifiable ledger', async () => {
    const l = (await app.inject('/api/ledger')).json();
    expect(l.verification.valid).toBe(true);
    expect(l.entries.length).toBeGreaterThan(10);
  });
});

describe('authentication and authorization', () => {
  it('rejects mutations without an actor', async () => {
    const r = await post(`/api/proposals/${ids.gantry}/votes`, undefined, { choice: 'yes' });
    expect(r.statusCode).toBe(401);
    expect(r.json().error).toBe('UNAUTHENTICATED');
  });

  it('returns 403 with every policy reason', async () => {
    const r = await post('/api/proposals', 'guest', wildCoffeeManifest());
    expect(r.statusCode).toBe(403);
    expect(r.json().error).toBe('POLICY_DENIED');
    expect(r.json().reasons.length).toBeGreaterThan(0);
  });

  it('blocks surveillance footage until the capability is unlocked', async () => {
    const r = await post('/api/surveillance/footage-access', 'dario', {
      purpose: 'Investigate theft report',
      caseId: 'CASE-1',
    });
    expect(r.statusCode).toBe(403);
  });

  it('blocks pentests without written scope', async () => {
    const r = await post('/api/security/pentests', 'dario', { target: 'api' });
    expect(r.statusCode).toBe(403);
  });

  it('validates request bodies', async () => {
    const r = await post(`/api/proposals/${ids.gantry}/votes`, 'noura', { choice: 'maybe' });
    expect(r.statusCode).toBe(400);
    const p = await post(`/api/proposals/${ids.gantry}/pledges`, 'noura', { amount: -5 });
    expect(p.statusCode).toBe(400);
  });

  it('rejects malformed manifests with 422', async () => {
    const r = await post('/api/proposals', 'ingrid', { title: 'x' });
    expect(r.statusCode).toBe(422);
    expect(r.json().issues.length).toBeGreaterThan(0);
  });
});

describe('proposal lifecycle over HTTP', () => {
  it('votes once per shareholder', async () => {
    expect(
      (await post(`/api/proposals/${ids.gantry}/votes`, 'noura', { choice: 'yes' })).statusCode,
    ).toBe(200);
    const again = await post(`/api/proposals/${ids.gantry}/votes`, 'noura', { choice: 'no' });
    expect(again.statusCode).toBe(409);
    expect(again.json().error).toBe('ALREADY_VOTED');
  });

  it('releases a milestone only after attestation, and never by the attestor', async () => {
    const url = `/api/proposals/${ids.electrical}/milestones/1`;
    expect((await post(`${url}/release`, 'lejla')).statusCode).toBe(409);
    const a = await post(`${url}/attestations`, 'kenan', {
      role: 'electrical_engineer',
      evidenceUri: 'oip://evidence/elec-m1.pdf',
    });
    expect(a.statusCode).toBe(200);
    expect((await post(`${url}/release`, 'kenan')).statusCode).toBe(403);
    const before = (await app.inject(`/api/proposals/${ids.electrical}`)).json().releasedAmount;
    const r = await post(`${url}/release`, 'lejla');
    expect(r.statusCode).toBe(200);
    expect(r.json().releasedAmount).toBeGreaterThan(before);
    expect((await app.inject('/api/ledger')).json().verification.valid).toBe(true);
  });

  it('lets the auditor check money flows', async () => {
    const r = await post(`/api/proposals/${ids.electrical}/audit`, 'jonas');
    expect(r.statusCode).toBe(200);
    expect(r.json().clean).toBe(true);
  });

  it('runs dry-run validation and cost estimates without changing state', async () => {
    const ok = (await post('/api/validate', undefined, wildCoffeeManifest())).json();
    expect(ok.passed).toBe(true);
    const bad = { ...wildCoffeeManifest(), requestedFunding: 16_000_000 };
    const fail = (await post('/api/validate', undefined, bad)).json();
    expect(fail.passed).toBe(false);
    const est = await post('/api/estimate', undefined, {
      category: 'commercial_hospitality',
      areaM2: 120,
      materials: [{ materialId: 'clt-fr', quantity: 10 }],
    });
    expect(est.statusCode).toBe(200);
    const e = est.json();
    expect((e.requiredFunding - e.totalCost) / e.requiredFunding).toBeGreaterThanOrEqual(0.4);
    expect((await app.inject('/api/proposals')).json()).toHaveLength(3);
  });

  it('explains decisions in the policy simulator', async () => {
    const r = await post('/api/policy/decide', undefined, {
      actorId: 'kenan',
      action: 'milestone.release',
      proposalId: ids.electrical,
      milestoneIndex: 1,
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().allowed).toBe(false);
    const unknown = await post('/api/policy/decide', undefined, {
      actorId: 'zz',
      action: 'proposal.read',
    });
    expect(unknown.statusCode).toBe(404);
  });

  it('gives identity verification and roles only to the right people', async () => {
    expect(
      (await post('/api/actors/guest/verify', 'haruto', { kycLevel: 'basic' })).statusCode,
    ).toBe(403);
    const v = await post('/api/actors/guest/verify', 'marko', { kycLevel: 'basic' });
    expect(v.statusCode).toBe(200);
    expect(v.json().identityVerified).toBe(true);
    expect((await post('/api/actors/marko/roles', 'marko', { role: 'treasurer' })).statusCode).toBe(
      403,
    );
  });

  it('attests and revokes evidence with the readiness engine re-locking', async () => {
    const before = (await app.inject('/api/readiness')).json();
    expect(before.capabilities.financial_infrastructure.unlocked).toBe(true);
    const denied = await post('/api/evidence/EV-0003/revoke', 'jonas', {
      reason: 'Bank account closed',
    });
    expect(denied.statusCode).toBe(403);
    const r = await post('/api/evidence/EV-0003/revoke', 'marko', {
      reason: 'Bank account closed',
    });
    expect(r.statusCode).toBe(200);
    const after = (await app.inject('/api/readiness')).json();
    expect(after.capabilities.financial_infrastructure.unlocked).toBe(false);
    expect(
      (await post('/api/evidence/EV-9999/revoke', 'marko', { reason: 'nope' })).statusCode,
    ).toBe(404);
    const bad = await post('/api/evidence', 'kenan', {
      type: 'electrical_inspection',
      uri: 'oip://x',
      validUntil: 'not-a-date',
    });
    expect(bad.statusCode).toBe(400);
  });

  it('cancels with refunds through the escrow', async () => {
    const url = `/api/proposals/${ids.electrical}/cancel`;
    expect((await post(url, 'haruto', { reason: 'Supplier failed' })).statusCode).toBe(403);
    const r = await post(url, 'dario', { reason: 'Supplier failed' });
    expect(r.statusCode).toBe(200);
    expect(r.json().status).toBe('cancelled');
    expect((await post(url, 'dario', { reason: 'again' })).statusCode).toBe(409);
  });
});
