import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  ACTIONS,
  DomainError,
  PolicyError,
  PROJECT_CATEGORIES,
  REQUIRED_PACKAGE_PATHS,
  ValidationFailed,
  buildingRules,
  estimateProjectCost,
  fundingPlan,
  spatialStage,
  validateProposal,
  type Enterprise,
  type ProjectManifest,
  type PolicyResource,
} from '@oip/core';

export interface OipServerOptions {
  enterprise: Enterprise;
  /**
   * Member on whose behalf `submit_contribution` acts. Every submission still passes the policy
   * engine, so an unverified or sanctioned member is refused exactly as in the web app.
   */
  actorId: string;
  now?: () => Date;
}

type ToolResult = {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

function ok(data: unknown): ToolResult {
  const structured =
    data && typeof data === 'object' && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : { result: data };
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    structuredContent: structured,
  };
}

function fail(error: string, details?: unknown): ToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify({ error, details }, null, 2) }],
    isError: true,
  };
}

/** Converts domain errors into tool errors the model can read and act on. */
function guarded(fn: () => ToolResult | Promise<ToolResult>): Promise<ToolResult> {
  return Promise.resolve()
    .then(fn)
    .catch((e: unknown) => {
      if (e instanceof PolicyError) return fail('POLICY_DENIED', e.reasons);
      if (e instanceof ValidationFailed) return fail('MANIFEST_INVALID', e.issues);
      if (e instanceof DomainError) return fail(e.code, e.message);
      throw e;
    });
}

const rect = z.object({
  x: z.number().describe('Lower-left x in site metres (0 = west edge)'),
  y: z.number().describe('Lower-left y in site metres (0 = south edge)'),
  width: z.number().positive(),
  depth: z.number().positive(),
});

export function createOipServer(opts: OipServerOptions): McpServer {
  const e = opts.enterprise;
  const now = opts.now ?? (() => new Date());
  const server = new McpServer(
    { name: 'open-infrastructure', version: '0.1.0' },
    {
      instructions:
        'Tools for designing Open Infrastructure Protocol (OIP) project packages for the living willow ' +
        'center. Read get_building_rules for the parcel first, keep the footprint out of reserved ' +
        'areas, use eco materials from get_material_catalog, price with estimate_project_cost (40 % ' +
        'gross margin) and run validate_manifest until it passes before submit_contribution.',
    },
  );

  server.registerTool(
    'get_site_geometry',
    {
      title: 'Site geometry',
      description:
        'Overall living center envelope (150 × 100 × 13 m), rail corridor and all parcels.',
      annotations: { readOnlyHint: true },
    },
    () => guarded(() => ok(e.site)),
  );

  server.registerTool(
    'get_zone',
    {
      title: 'Parcel zone',
      description: 'Zone, status, bounds and reserved areas of one parcel, e.g. "A-01".',
      inputSchema: { parcelId: z.string() },
      annotations: { readOnlyHint: true },
    },
    ({ parcelId }) =>
      guarded(() => {
        const p = e.site.parcels.find((x) => x.id === parcelId);
        if (!p) return fail('PARCEL_NOT_FOUND', parcelId);
        return ok(p);
      }),
  );

  server.registerTool(
    'get_building_rules',
    {
      title: 'Building rules',
      description:
        'Every constraint for a parcel: height, loads, utilities, fire class, reserved areas, margin ' +
        'rule, required package files and which enterprise capabilities each category needs.',
      inputSchema: { parcelId: z.string() },
      annotations: { readOnlyHint: true },
    },
    ({ parcelId }) =>
      guarded(() => {
        const r = buildingRules(e.site, parcelId);
        return r ? ok(r) : fail('PARCEL_NOT_FOUND', parcelId);
      }),
  );

  server.registerTool(
    'get_material_catalog',
    {
      title: 'Material catalog',
      description: 'Approved materials with unit cost (euro cents), fire class and eco flag.',
      inputSchema: { ecoOnly: z.boolean().optional() },
      annotations: { readOnlyHint: true },
    },
    ({ ecoOnly }) =>
      guarded(() => ok({ materials: e.catalog.filter((m) => !ecoOnly || m.ecoCertified) })),
  );

  server.registerTool(
    'get_package_template',
    {
      title: 'Package template',
      description:
        'Folder layout every OIP project package (zip) must contain, plus a manifest skeleton.',
      inputSchema: { category: z.enum(PROJECT_CATEGORIES), parcelId: z.string() },
      annotations: { readOnlyHint: true },
    },
    ({ category, parcelId }) =>
      guarded(() =>
        ok({
          requiredPaths: REQUIRED_PACKAGE_PATHS,
          manifestSkeleton: {
            schemaVersion: 'oip/1',
            category,
            parcelId,
            title: '',
            version: '1.0.0',
            summary: '',
            authors: [{ name: '' }],
            files: [...REQUIRED_PACKAGE_PATHS],
            geometry: {
              footprint: { x: 0, y: 0, width: 0, depth: 0 },
              heightM: 0,
              floorLoadKnPerM2: 0,
              electricalDemandKw: 0,
              waterDemandM3PerDay: 0,
            },
            materials: [],
            sustainability: { energyClass: 'A', renewableShare: 0.2 },
            safety: { maxOccupancy: 0, fireExits: 1 },
            costs: {
              construction: 0,
              equipment: 0,
              marketing: 0,
              management: 0,
              contingency: 0,
              other: 0,
            },
            requestedFunding: 0,
            milestones: [],
            vendors: [],
          },
          notes:
            'Amounts are integer euro cents. Use validate_manifest to see every remaining issue.',
        }),
      ),
  );

  server.registerTool(
    'validate_geometry',
    {
      title: 'Validate geometry',
      description:
        'Quick spatial check of a footprint and height on a parcel before writing a full manifest.',
      inputSchema: {
        parcelId: z.string(),
        category: z.enum(PROJECT_CATEGORIES),
        footprint: rect,
        heightM: z.number().positive(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ parcelId, category, footprint, heightM }) =>
      guarded(() => {
        const partial = {
          parcelId,
          category,
          geometry: {
            footprint,
            heightM,
            floorLoadKnPerM2: 0,
            electricalDemandKw: 0,
            waterDemandM3PerDay: 0,
          },
        } as unknown as ProjectManifest;
        return ok(spatialStage(partial, e.site));
      }),
  );

  server.registerTool(
    'estimate_project_cost',
    {
      title: 'Estimate cost',
      description:
        'Indicative cost breakdown and the funding needed for a 40 % gross margin. Not a quotation.',
      inputSchema: {
        category: z.enum(PROJECT_CATEGORIES),
        areaM2: z.number().positive(),
        materials: z.array(
          z.object({ materialId: z.string(), quantity: z.number().nonnegative() }),
        ),
        equipment: z.number().int().nonnegative().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    (input) =>
      guarded(() => {
        const est = estimateProjectCost(
          {
            category: input.category,
            areaM2: input.areaM2,
            materials: input.materials,
            ...(input.equipment !== undefined ? { equipment: input.equipment } : {}),
          },
          e.catalog,
        );
        return ok({ ...est, funding: fundingPlan(est.costs, est.requiredFunding) });
      }),
  );

  server.registerTool(
    'validate_manifest',
    {
      title: 'Validate manifest',
      description:
        'Runs the full pipeline (schema, spatial, engineering, environmental, safety, financial) without submitting.',
      inputSchema: { manifest: z.record(z.string(), z.unknown()) },
      annotations: { readOnlyHint: true },
    },
    ({ manifest }) =>
      guarded(() =>
        ok(validateProposal(manifest, { site: e.site, catalog: e.catalog, now: now() })),
      ),
  );

  server.registerTool(
    'submit_contribution',
    {
      title: 'Submit proposal',
      description:
        'Submits a manifest as a proposal on behalf of the configured member. It goes through the same ' +
        'policy and validation as the web app; a passing proposal opens a shareholder vote. No money moves.',
      inputSchema: { manifest: z.record(z.string(), z.unknown()) },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    ({ manifest }) =>
      guarded(() => {
        const p = e.submitProposal(opts.actorId, manifest);
        return ok({ id: p.id, status: p.status, validation: p.validation });
      }),
  );

  server.registerTool(
    'get_review_status',
    {
      title: 'Review status',
      description: 'Status, validation, vote, funding and milestones of a proposal.',
      inputSchema: { proposalId: z.string() },
      annotations: { readOnlyHint: true },
    },
    ({ proposalId }) =>
      guarded(() => {
        const p = e.getProposal(proposalId);
        return ok({
          id: p.id,
          title: p.manifest.title,
          status: p.status,
          validation: p.validation,
          vote: p.vote,
          pledged: p.pledges.reduce((s, x) => s + x.amount, 0),
          lockedAmount: p.lockedAmount,
          releasedAmount: p.releasedAmount,
          milestones: p.milestones,
        });
      }),
  );

  server.registerTool(
    'get_readiness',
    {
      title: 'Enterprise readiness',
      description: 'Current enterprise state and which capabilities are unlocked or missing.',
      annotations: { readOnlyHint: true },
    },
    () => guarded(() => ok(e.readiness())),
  );

  server.registerTool(
    'explain_policy',
    {
      title: 'Explain policy',
      description: 'Whether a member may take an action and every reason if not. Changes nothing.',
      inputSchema: {
        actorId: z.string(),
        action: z.enum(ACTIONS),
        proposalId: z.string().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ actorId, action, proposalId }) =>
      guarded(() => {
        e.getActor(actorId);
        const resource: PolicyResource = proposalId
          ? { kind: 'proposal', proposal: e.getProposal(proposalId) }
          : { kind: 'none' };
        return ok(e.decide(actorId, action, resource));
      }),
  );

  return server;
}
