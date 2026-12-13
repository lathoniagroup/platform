import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import { z } from 'zod';
import {
  ACTIONS,
  BALLOT_CHOICES,
  DomainError,
  EVIDENCE_TYPES,
  Ledger,
  PolicyError,
  PROJECT_CATEGORIES,
  ROLES,
  ValidationFailed,
  buildingRules,
  describeRules,
  estimateProjectCost,
  fundingPlan,
  validateProposal,
  type Action,
  type Actor,
  type Enterprise,
  type PolicyResource,
} from '@oip/core';

export interface AppOptions {
  enterprise: Enterprise;
  logger?: boolean;
  /** Origins allowed by CORS. Defaults to the local web app. */
  corsOrigins?: string[];
  now?: () => Date;
}

/**
 * PROTOTYPE AUTHENTICATION. The caller names themselves in the `x-oip-actor` header.
 * This stands in for a real identity provider (OIDC for people, SIWE for wallets) and must be
 * replaced before any non-local use. Authorization itself is real: every mutation goes through
 * the policy engine in @oip/core, never through checks in this file.
 */
export const ACTOR_HEADER = 'x-oip-actor';

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

const NOT_FOUND_CODES = new Set([
  'ACTOR_NOT_FOUND',
  'PROPOSAL_NOT_FOUND',
  'EVIDENCE_NOT_FOUND',
  'MILESTONE_NOT_FOUND',
]);

const cents = z.number().int().positive().max(1_000_000_000_00);
const idParam = z.object({ id: z.string().min(1).max(64) });
const milestoneParam = idParam.extend({ index: z.coerce.number().int().min(0).max(50) });

const bodies = {
  vote: z.object({ choice: z.enum(BALLOT_CHOICES) }).strict(),
  pledge: z.object({ amount: cents }).strict(),
  team: z
    .object({
      projectManagerId: z.string().min(1),
      procurementLeadId: z.string().min(1),
      marketingLeadId: z.string().min(1).optional(),
      contractorAgency: z.string().min(1).max(200),
    })
    .strict(),
  attest: z.object({ role: z.enum(ROLES), evidenceUri: z.string().min(1).max(500) }).strict(),
  cancel: z.object({ reason: z.string().min(3).max(500) }).strict(),
  evidence: z
    .object({
      type: z.enum(EVIDENCE_TYPES),
      uri: z.string().min(1).max(500),
      validUntil: z.iso.datetime(),
      sourceProposalId: z.string().optional(),
    })
    .strict(),
  revoke: z.object({ reason: z.string().min(3).max(500) }).strict(),
  verify: z.object({ kycLevel: z.enum(['basic', 'enhanced']) }).strict(),
  role: z.object({ role: z.enum(ROLES), grant: z.boolean().default(true) }).strict(),
  estimate: z
    .object({
      category: z.enum(PROJECT_CATEGORIES),
      areaM2: z.number().positive().max(15_000),
      materials: z
        .array(z.object({ materialId: z.string(), quantity: z.number().nonnegative() }))
        .max(200),
      equipment: z.number().int().nonnegative().optional(),
    })
    .strict(),
  footage: z.object({ purpose: z.string().min(3).max(300), caseId: z.string().min(1) }).strict(),
  pentest: z.object({ target: z.string().min(1).max(200) }).strict(),
  decide: z
    .object({
      actorId: z.string().min(1),
      action: z.enum(ACTIONS),
      proposalId: z.string().optional(),
      milestoneIndex: z.number().int().min(0).optional(),
      amount: z.number().int().nonnegative().optional(),
      attestationRole: z.enum(ROLES).optional(),
    })
    .strict(),
};

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) {
    throw new HttpError(
      400,
      'BAD_REQUEST',
      r.error.issues.map((i) => `${i.path.join('.') || '(body)'}: ${i.message}`).join('; '),
    );
  }
  return r.data;
}

/** What anyone may see about a member. KYC level, nationality and screening stay private. */
function publicActor(e: Enterprise, a: Actor) {
  return {
    id: a.id,
    displayName: a.displayName,
    roles: a.roles,
    effectiveRoles: e.effectiveRolesOf(a.id),
    identityVerified: a.attributes.identityVerified,
  };
}

export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const e = opts.enterprise;
  const now = opts.now ?? (() => new Date());
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 1_048_576 });
  await app.register(cors, {
    origin: opts.corsOrigins ?? ['http://localhost:5173', 'http://127.0.0.1:5173'],
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof PolicyError)
      return reply.code(403).send({ error: 'POLICY_DENIED', reasons: err.reasons });
    if (err instanceof ValidationFailed)
      return reply.code(422).send({ error: 'MANIFEST_INVALID', issues: err.issues });
    if (err instanceof DomainError)
      return reply
        .code(NOT_FOUND_CODES.has(err.code) ? 404 : 409)
        .send({ error: err.code, message: err.message });
    if (err instanceof HttpError)
      return reply.code(err.status).send({ error: err.code, message: err.message });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500)
      return reply.code(status).send({ error: 'BAD_REQUEST', message: (err as Error).message });
    app.log.error(err);
    return reply.code(500).send({ error: 'INTERNAL' });
  });

  /** Resolves the calling actor. Mutations require one; reads accept anonymous callers. */
  const caller = (req: FastifyRequest, required: boolean): Actor | undefined => {
    const raw = req.headers[ACTOR_HEADER];
    const id = Array.isArray(raw) ? raw[0] : raw;
    if (!id) {
      if (required) throw new HttpError(401, 'UNAUTHENTICATED', `Send the ${ACTOR_HEADER} header`);
      return undefined;
    }
    try {
      return e.getActor(id);
    } catch {
      throw new HttpError(401, 'UNKNOWN_ACTOR');
    }
  };
  const actorId = (req: FastifyRequest) => (caller(req, true) as Actor).id;
  const proposalOr404 = (id: string) => e.getProposal(id);

  // ---------------------------------------------------------------- reads

  app.get('/health', async () => ({
    ok: true,
    ledgerValid: Ledger.verify(e.ledgerEntries()).valid,
  }));

  app.get('/api/site', async () => e.site);
  app.get('/api/parcels', async () => e.site.parcels);
  app.get('/api/parcels/:id', async (req) => {
    const { id } = parse(idParam, req.params);
    const rules = buildingRules(e.site, id);
    if (!rules) throw new HttpError(404, 'PARCEL_NOT_FOUND');
    return rules;
  });
  app.get('/api/catalog', async () => e.catalog);
  app.get('/api/readiness', async () => e.readiness());
  app.get('/api/policy/rules', async () => describeRules());

  app.get('/api/me', async (req) => {
    const a = caller(req, true) as Actor;
    return { ...publicActor(e, a), attributes: a.attributes };
  });
  app.get('/api/actors', async () => e.listActors().map((a) => publicActor(e, a)));
  app.get('/api/actors/:id', async (req) => {
    const { id } = parse(idParam, req.params);
    const target = e.getActor(id);
    const me = caller(req, false);
    const canSeePrivate =
      me &&
      (me.id === id ||
        e.decide(me.id, 'actor.verify_identity', { kind: 'actor', targetActorId: id }).allowed);
    return canSeePrivate
      ? { ...publicActor(e, target), attributes: target.attributes }
      : publicActor(e, target);
  });

  app.get('/api/evidence', async () => e.listEvidence());
  app.get('/api/proposals', async () =>
    e.listProposals().map((p) => ({
      id: p.id,
      title: p.manifest.title,
      category: p.manifest.category,
      parcelId: p.manifest.parcelId,
      proposerId: p.proposerId,
      status: p.status,
      requestedFunding: p.manifest.requestedFunding,
      pledgedAmount: p.pledges.reduce((s, x) => s + x.amount, 0),
      lockedAmount: p.lockedAmount,
      releasedAmount: p.releasedAmount,
      validationPassed: p.validation?.passed ?? false,
    })),
  );
  app.get('/api/proposals/:id', async (req) => {
    const p = proposalOr404(parse(idParam, req.params).id);
    return { ...p, funding: fundingPlan(p.manifest.costs, p.manifest.requestedFunding) };
  });

  app.get('/api/ledger', async () => {
    const entries = e.ledgerEntries();
    return { verification: Ledger.verify(entries), entries };
  });

  /** Policy simulator: explains, without changing anything, whether someone could take an action. */
  app.post('/api/policy/decide', async (req) => {
    const b = parse(bodies.decide, req.body);
    let resource: PolicyResource = { kind: 'none' };
    if (b.proposalId) {
      resource = {
        kind: 'proposal',
        proposal: proposalOr404(b.proposalId),
        ...(b.milestoneIndex !== undefined ? { milestoneIndex: b.milestoneIndex } : {}),
        ...(b.amount !== undefined ? { amount: b.amount } : {}),
        ...(b.attestationRole ? { attestationRole: b.attestationRole } : {}),
      };
    }
    e.getActor(b.actorId);
    return e.decide(b.actorId, b.action as Action, resource);
  });

  // ---------------------------------------------------------------- design tools (no state change)

  app.post('/api/validate', async (req) =>
    validateProposal(req.body, { site: e.site, catalog: e.catalog, now: now() }),
  );
  app.post('/api/estimate', async (req) =>
    estimateProjectCost(parse(bodies.estimate, req.body), e.catalog),
  );

  // ---------------------------------------------------------------- mutations (all policy-gated in core)

  const created = (reply: FastifyReply, body: unknown) => reply.code(201).send(body);

  app.post('/api/proposals', async (req, reply) =>
    created(reply, e.submitProposal(actorId(req), req.body)),
  );
  app.post('/api/proposals/:id/resubmit', async (req) =>
    e.resubmitProposal(actorId(req), parse(idParam, req.params).id, req.body),
  );
  app.post('/api/proposals/:id/revalidate', async (req) =>
    e.revalidate(actorId(req), parse(idParam, req.params).id),
  );
  app.post('/api/proposals/:id/votes', async (req) =>
    e.castVote(actorId(req), parse(idParam, req.params).id, parse(bodies.vote, req.body).choice),
  );
  app.post('/api/proposals/:id/close-vote', async (req) =>
    e.closeVote(actorId(req), parse(idParam, req.params).id),
  );
  app.post('/api/proposals/:id/pledges', async (req) =>
    e.pledge(actorId(req), parse(idParam, req.params).id, parse(bodies.pledge, req.body).amount),
  );
  app.post('/api/proposals/:id/lock', async (req) =>
    e.lockCapital(actorId(req), parse(idParam, req.params).id),
  );
  app.post('/api/proposals/:id/execution-team', async (req) => {
    const b = parse(bodies.team, req.body);
    return e.assignExecutionTeam(actorId(req), parse(idParam, req.params).id, {
      projectManagerId: b.projectManagerId,
      procurementLeadId: b.procurementLeadId,
      contractorAgency: b.contractorAgency,
      ...(b.marketingLeadId ? { marketingLeadId: b.marketingLeadId } : {}),
    });
  });
  app.post('/api/proposals/:id/confirm-readiness', async (req) =>
    e.confirmReadiness(actorId(req), parse(idParam, req.params).id),
  );
  app.post('/api/proposals/:id/milestones/:index/attestations', async (req) => {
    const { id, index } = parse(milestoneParam, req.params);
    const b = parse(bodies.attest, req.body);
    return e.attestMilestone(actorId(req), id, index, b.role, b.evidenceUri);
  });
  app.post('/api/proposals/:id/milestones/:index/release', async (req) => {
    const { id, index } = parse(milestoneParam, req.params);
    return e.releaseMilestone(actorId(req), id, index);
  });
  app.post('/api/proposals/:id/cancel', async (req) =>
    e.cancel(actorId(req), parse(idParam, req.params).id, parse(bodies.cancel, req.body).reason),
  );
  app.post('/api/proposals/:id/audit', async (req) =>
    e.audit(actorId(req), parse(idParam, req.params).id),
  );

  app.post('/api/evidence', async (req, reply) =>
    created(reply, e.attestEvidence(actorId(req), parse(bodies.evidence, req.body))),
  );
  app.post('/api/evidence/:id/revoke', async (req) =>
    e.revokeEvidence(
      actorId(req),
      parse(idParam, req.params).id,
      parse(bodies.revoke, req.body).reason,
    ),
  );
  app.post('/api/actors/:id/verify', async (req) =>
    publicActor(
      e,
      e.verifyIdentity(
        actorId(req),
        parse(idParam, req.params).id,
        parse(bodies.verify, req.body).kycLevel,
      ),
    ),
  );
  app.post('/api/actors/:id/roles', async (req) => {
    const b = parse(bodies.role, req.body);
    return publicActor(
      e,
      e.assignRole(actorId(req), parse(idParam, req.params).id, b.role, b.grant),
    );
  });
  app.post('/api/surveillance/footage-access', async (req) => {
    const b = parse(bodies.footage, req.body);
    return e.requestFootageAccess(actorId(req), b.purpose, b.caseId);
  });
  app.post('/api/security/pentests', async (req) =>
    e.startPentest(actorId(req), parse(bodies.pentest, req.body).target),
  );

  return app;
}
