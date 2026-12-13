import { beforeEach, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createDemoEnterprise, wildCoffeeManifest, type Enterprise } from '@oip/core';
import { createOipServer } from '../src/server.js';

const NOW = new Date('2026-12-12T12:00:00Z');

let client: Client;
let enterprise: Enterprise;

async function connect(actorId: string) {
  enterprise = await createDemoEnterprise({ now: () => NOW });
  const server = createOipServer({ enterprise, actorId, now: () => NOW });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(b);
}

async function call(name: string, args: Record<string, unknown> = {}) {
  const r = await client.callTool({ name, arguments: args });
  const text = (r.content as Array<{ text: string }>)[0]?.text ?? '{}';
  return { isError: Boolean(r.isError), data: JSON.parse(text) };
}

describe('OIP MCP server', () => {
  beforeEach(() => connect('ingrid'));

  it('lists the design tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        'estimate_project_cost',
        'explain_policy',
        'get_building_rules',
        'get_material_catalog',
        'get_package_template',
        'get_readiness',
        'get_review_status',
        'get_site_geometry',
        'get_zone',
        'submit_contribution',
        'validate_geometry',
        'validate_manifest',
      ].sort(),
    );
  });

  it('serves site, zones, rules and catalog', async () => {
    expect((await call('get_site_geometry')).data.heightM).toBe(13);
    expect((await call('get_zone', { parcelId: 'A-01' })).data.zone).toBe('commercial');
    expect((await call('get_zone', { parcelId: 'Q-00' })).isError).toBe(true);
    const rules = (await call('get_building_rules', { parcelId: 'T-01' })).data;
    expect(rules.reserved.some((r: { id: string }) => r.id === 'GANTRY-DEPOT')).toBe(true);
    expect((await call('get_building_rules', { parcelId: 'Q-00' })).isError).toBe(true);
    const all = (await call('get_material_catalog')).data.materials;
    const eco = (await call('get_material_catalog', { ecoOnly: true })).data.materials;
    expect(eco.length).toBeLessThan(all.length);
    const tpl = (
      await call('get_package_template', { category: 'commercial_retail', parcelId: 'A-02' })
    ).data;
    expect(tpl.requiredPaths).toContain('manifest.json');
  });

  it('catches a footprint that collides with the gantry depot', async () => {
    const r = await call('validate_geometry', {
      parcelId: 'T-01',
      category: 'electrical',
      footprint: { x: 122, y: 22, width: 5, depth: 5 },
      heightM: 4,
    });
    expect(r.data.status).toBe('fail');
    expect(JSON.stringify(r.data)).toContain('RESERVED_AREA_COLLISION');
  });

  it('estimates cost with a 40 % gross margin', async () => {
    const r = await call('estimate_project_cost', {
      category: 'commercial_retail',
      areaM2: 80,
      materials: [{ materialId: 'clt-fr', quantity: 4 }],
      equipment: 1_000_000,
    });
    expect(r.data.funding.meetsMarginRule).toBe(true);
    expect(r.data.funding.effectiveMargin).toBeGreaterThanOrEqual(0.4);
  });

  it('validates and submits a manifest through the policy engine', async () => {
    const m = { ...wildCoffeeManifest(), title: 'Second café', parcelId: 'A-03' };
    const v = await call('validate_manifest', { manifest: m });
    expect(typeof v.data.passed).toBe('boolean');
    const s = await call('submit_contribution', { manifest: m });
    expect(s.isError).toBe(false);
    const st = await call('get_review_status', { proposalId: s.data.id });
    expect(st.data.title).toBe('Second café');
    expect((await call('get_review_status', { proposalId: 'nope' })).isError).toBe(true);
    expect((await call('submit_contribution', { manifest: { title: 'x' } })).data.error).toBe(
      'MANIFEST_INVALID',
    );
  });

  it('explains policy and readiness', async () => {
    const d = await call('explain_policy', { actorId: 'guest', action: 'proposal.submit' });
    expect(d.data.allowed).toBe(false);
    const withProposal = await call('explain_policy', {
      actorId: 'kenan',
      action: 'milestone.release',
      proposalId: enterprise.listProposals()[0]?.id,
    });
    expect(withProposal.data.allowed).toBe(false);
    expect((await call('get_readiness')).data.state).toBe('Foundation');
  });
});

describe('OIP MCP server as an unverified member', () => {
  beforeEach(() => connect('guest'));

  it('refuses submissions with the policy reasons', async () => {
    const r = await call('submit_contribution', { manifest: wildCoffeeManifest() });
    expect(r.isError).toBe(true);
    expect(r.data.error).toBe('POLICY_DENIED');
    expect(r.data.details.length).toBeGreaterThan(0);
  });
});
