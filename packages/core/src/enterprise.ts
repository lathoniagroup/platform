import { canClose, castBallot, openVote, tally } from './governance/voting.js';
import { Ledger } from './ledger/ledger.js';
import { enforce, evaluate, type PolicyDecision, type PolicyResource } from './policy/engine.js';
import { effectiveRoles } from './policy/rbac.js';
import { CATEGORY_COMPLETION_EVIDENCE } from './readiness/catalog.js';
import { computeReadiness, diffReadiness, unlockedSet } from './readiness/engine.js';
import { parseManifest } from './validation/schema.js';
import { validateProposal } from './validation/pipeline.js';
import type {
  Action,
  Actor,
  Ballot,
  CatalogMaterial,
  Cents,
  Evidence,
  EvidenceType,
  ExecutionTeam,
  KycLevel,
  LedgerEntry,
  Proposal,
  ProposalStatus,
  ReadinessSnapshot,
  Role,
  SiteGeometry,
} from './types.js';

/** Escrow port. The in-memory adapter mirrors the Solidity ProposalEscrow semantics. */
export interface EscrowAdapter {
  lock(proposalId: string, amount: Cents, milestones: Cents[]): Promise<string>;
  release(proposalId: string, milestoneIndex: number): Promise<string>;
  refund(proposalId: string): Promise<string>;
  balance(proposalId: string): Promise<{ locked: Cents; released: Cents; refunded: Cents }>;
}

export class InMemoryEscrow implements EscrowAdapter {
  private readonly vaults = new Map<
    string,
    { milestones: Cents[]; locked: Cents; released: Cents; refunded: Cents; next: number }
  >();
  private tx = 0;

  private ref(): string {
    this.tx += 1;
    return `mem-tx-${this.tx.toString().padStart(6, '0')}`;
  }

  async lock(id: string, amount: Cents, milestones: Cents[]): Promise<string> {
    if (this.vaults.has(id)) throw new DomainError('ESCROW_ALREADY_LOCKED');
    if (milestones.reduce((s, m) => s + m, 0) !== amount)
      throw new DomainError('ESCROW_MILESTONE_SUM_MISMATCH');
    this.vaults.set(id, { milestones, locked: amount, released: 0, refunded: 0, next: 0 });
    return this.ref();
  }

  async release(id: string, idx: number): Promise<string> {
    const v = this.vaults.get(id);
    if (!v) throw new DomainError('ESCROW_NOT_FOUND');
    if (idx !== v.next) throw new DomainError('ESCROW_OUT_OF_ORDER');
    const amt = v.milestones[idx];
    if (amt === undefined) throw new DomainError('ESCROW_MILESTONE_NOT_FOUND');
    if (v.released + v.refunded + amt > v.locked) throw new DomainError('ESCROW_INSUFFICIENT');
    v.released += amt;
    v.next += 1;
    return this.ref();
  }

  async refund(id: string): Promise<string> {
    const v = this.vaults.get(id);
    if (!v) throw new DomainError('ESCROW_NOT_FOUND');
    v.refunded = v.locked - v.released;
    v.next = v.milestones.length;
    return this.ref();
  }

  async balance(id: string) {
    const v = this.vaults.get(id);
    return v
      ? { locked: v.locked, released: v.released, refunded: v.refunded }
      : { locked: 0, released: 0, refunded: 0 };
  }
}

export class DomainError extends Error {
  readonly code: string;
  constructor(code: string, message?: string) {
    super(message ?? code);
    this.name = 'DomainError';
    this.code = code;
  }
}

export class ValidationFailed extends Error {
  readonly issues: Array<{ path: string; message: string }>;
  constructor(issues: Array<{ path: string; message: string }>) {
    super('Manifest does not match the oip/1 schema');
    this.name = 'ValidationFailed';
    this.issues = issues;
  }
}

export interface EnterpriseSeed {
  site: SiteGeometry;
  catalog: CatalogMaterial[];
  actors: Actor[];
  evidence?: Evidence[];
  pentestAuthorizations?: Array<{ actorId: string; target: string; validUntil: string }>;
}

export interface EnterpriseOptions {
  now?: () => Date;
  escrow?: EscrowAdapter;
}

const SYSTEM = 'system';

/**
 * Application service. Every state change goes through `enforce` (server-side policy), is applied
 * atomically to the in-memory model and is written to the hash-chained ledger.
 */
export class Enterprise {
  readonly site: SiteGeometry;
  readonly catalog: readonly CatalogMaterial[];
  readonly ledger = new Ledger();
  private readonly actors = new Map<string, Actor>();
  private readonly evidence: Evidence[] = [];
  private readonly proposals = new Map<string, Proposal>();
  private readonly pentestAuthorizations: NonNullable<EnterpriseSeed['pentestAuthorizations']>;
  private readonly now: () => Date;
  private readonly escrow: EscrowAdapter;
  private lastReadiness: ReadinessSnapshot;
  private seq = 0;
  private evSeq = 0;

  constructor(seed: EnterpriseSeed, opts: EnterpriseOptions = {}) {
    this.site = structuredClone(seed.site);
    this.catalog = structuredClone(seed.catalog);
    for (const a of seed.actors) this.actors.set(a.id, structuredClone(a));
    for (const e of seed.evidence ?? []) this.evidence.push(structuredClone(e));
    this.evSeq = this.evidence.length;
    this.pentestAuthorizations = structuredClone(seed.pentestAuthorizations ?? []);
    this.now = opts.now ?? (() => new Date());
    this.escrow = opts.escrow ?? new InMemoryEscrow();
    this.lastReadiness = this.computeReadiness();
    this.ledger.append({
      at: this.now().toISOString(),
      type: 'enterprise.genesis',
      actorId: SYSTEM,
      data: { site: this.site.id, state: this.lastReadiness.state },
    });
  }

  // ------------------------------------------------------------------ queries

  listActors(): Actor[] {
    return [...this.actors.values()].map((a) => structuredClone(a));
  }

  getActor(id: string): Actor {
    const a = this.actors.get(id);
    if (!a) throw new DomainError('ACTOR_NOT_FOUND', `Unknown actor ${id}`);
    return a;
  }

  listEvidence(): Evidence[] {
    return structuredClone(this.evidence);
  }

  listProposals(): Proposal[] {
    return [...this.proposals.values()].map((p) => structuredClone(p));
  }

  getProposal(id: string): Proposal {
    const p = this.proposals.get(id);
    if (!p) throw new DomainError('PROPOSAL_NOT_FOUND', `Unknown proposal ${id}`);
    return structuredClone(p);
  }

  ledgerEntries(): readonly LedgerEntry[] {
    return this.ledger.all();
  }

  private computeReadiness(): ReadinessSnapshot {
    return computeReadiness({
      actors: [...this.actors.values()],
      evidence: this.evidence,
      now: this.now(),
      siteJurisdiction: this.site.jurisdiction,
    });
  }

  /** Current readiness. Re-locks caused by time (expired licences/evidence) are recorded here. */
  readiness(): ReadinessSnapshot {
    this.syncReadiness(SYSTEM);
    return structuredClone(this.lastReadiness);
  }

  private syncReadiness(actorId: string): void {
    const next = this.computeReadiness();
    const { changes, stateChanged } = diffReadiness(this.lastReadiness, next);
    for (const c of changes) {
      this.ledger.append({
        at: next.computedAt,
        type: c.to ? 'capability.unlocked' : 'capability.locked',
        actorId,
        subjectId: c.capability,
        data: { missing: next.capabilities[c.capability].missing },
      });
    }
    if (stateChanged) {
      this.ledger.append({
        at: next.computedAt,
        type: 'enterprise.state_changed',
        actorId,
        data: { from: this.lastReadiness.state, to: next.state },
      });
    }
    this.lastReadiness = next;
  }

  /** Dry-run a policy decision (used by the UI policy simulator and the MCP server). */
  decide(
    actorId: string,
    action: Action,
    resource: PolicyResource = { kind: 'none' },
  ): PolicyDecision {
    return evaluate({
      subject: this.getActor(actorId),
      action,
      resource,
      env: this.env(),
    });
  }

  effectiveRolesOf(actorId: string): Role[] {
    return effectiveRoles(this.getActor(actorId), {
      now: this.now(),
      siteJurisdiction: this.site.jurisdiction,
    });
  }

  private env() {
    this.syncReadiness(SYSTEM);
    return {
      now: this.now(),
      siteJurisdiction: this.site.jurisdiction,
      unlocked: unlockedSet(this.lastReadiness),
    };
  }

  private gate(actorId: string, action: Action, resource: PolicyResource): Actor {
    const subject = this.getActor(actorId);
    enforce({ subject, action, resource, env: this.env() });
    return subject;
  }

  private mutable(id: string): Proposal {
    const p = this.proposals.get(id);
    if (!p) throw new DomainError('PROPOSAL_NOT_FOUND', `Unknown proposal ${id}`);
    return p;
  }

  private requireStatus(p: Proposal, ...allowed: ProposalStatus[]): void {
    if (!allowed.includes(p.status))
      throw new DomainError(
        'INVALID_STATE',
        `${p.id} is ${p.status}; expected ${allowed.join(' or ')}`,
      );
  }

  private record(
    p: Proposal,
    action: Action | 'proposal.status',
    actorId: string,
    detail?: Record<string, unknown>,
  ): void {
    const at = this.now().toISOString();
    p.history.push({ action, actorId, at, ...(detail ? { detail } : {}) });
    this.ledger.append({ at, type: action, actorId, subjectId: p.id, data: detail ?? {} });
  }

  private setStatus(p: Proposal, status: ProposalStatus, actorId: string, why?: string): void {
    const from = p.status;
    p.status = status;
    this.record(p, 'proposal.status', actorId, { from, to: status, ...(why ? { why } : {}) });
  }

  // ------------------------------------------------------------------ people

  verifyIdentity(actorId: string, targetId: string, kycLevel: KycLevel): Actor {
    this.gate(actorId, 'actor.verify_identity', { kind: 'actor', targetActorId: targetId });
    const t = this.getActor(targetId);
    t.attributes.identityVerified = true;
    t.attributes.identityVerifiedBy = actorId;
    t.attributes.kycLevel = kycLevel;
    t.attributes.sanctionsScreened = true;
    this.ledger.append({
      at: this.now().toISOString(),
      type: 'actor.verify_identity',
      actorId,
      subjectId: targetId,
      data: { kycLevel },
    });
    this.syncReadiness(actorId);
    return structuredClone(t);
  }

  assignRole(actorId: string, targetId: string, role: Role, grant = true): Actor {
    this.gate(actorId, 'role.assign', { kind: 'actor', targetActorId: targetId, role });
    const t = this.getActor(targetId);
    if (grant && !t.roles.includes(role)) t.roles.push(role);
    if (!grant) t.roles = t.roles.filter((r) => r !== role);
    this.ledger.append({
      at: this.now().toISOString(),
      type: grant ? 'role.granted' : 'role.revoked',
      actorId,
      subjectId: targetId,
      data: { role },
    });
    this.syncReadiness(actorId);
    return structuredClone(t);
  }

  /** Test/demo hook: replace an actor's attributes (e.g. let a licence expire). Not exposed by the API. */
  updateActorAttributes(targetId: string, patch: Partial<Actor['attributes']>): void {
    const t = this.getActor(targetId);
    t.attributes = { ...t.attributes, ...patch };
    this.syncReadiness(SYSTEM);
  }

  // ------------------------------------------------------------------ evidence

  attestEvidence(
    actorId: string,
    input: { type: EvidenceType; uri: string; validUntil: string; sourceProposalId?: string },
  ): Evidence {
    this.gate(actorId, 'evidence.attest', { kind: 'evidence', evidenceType: input.type });
    if (new Date(input.validUntil).getTime() <= this.now().getTime())
      throw new DomainError('EVIDENCE_ALREADY_EXPIRED');
    this.evSeq += 1;
    const ev: Evidence = {
      id: `EV-${this.evSeq.toString().padStart(4, '0')}`,
      type: input.type,
      attestedBy: actorId,
      issuedAt: this.now().toISOString(),
      validUntil: input.validUntil,
      uri: input.uri,
      ...(input.sourceProposalId ? { sourceProposalId: input.sourceProposalId } : {}),
    };
    this.evidence.push(ev);
    this.ledger.append({
      at: ev.issuedAt,
      type: 'evidence.attested',
      actorId,
      subjectId: ev.id,
      data: { type: ev.type, validUntil: ev.validUntil },
    });
    this.syncReadiness(actorId);
    return structuredClone(ev);
  }

  revokeEvidence(actorId: string, evidenceId: string, reason: string): Evidence {
    const ev = this.evidence.find((e) => e.id === evidenceId);
    if (!ev) throw new DomainError('EVIDENCE_NOT_FOUND');
    this.gate(actorId, 'evidence.revoke', { kind: 'evidence', evidenceType: ev.type });
    ev.revoked = true;
    this.ledger.append({
      at: this.now().toISOString(),
      type: 'evidence.revoked',
      actorId,
      subjectId: ev.id,
      data: { type: ev.type, reason },
    });
    this.syncReadiness(actorId);
    return structuredClone(ev);
  }

  // ------------------------------------------------------------------ proposals

  /** Submit a project package. Validation runs server-side; passing packages go straight to a vote. */
  submitProposal(actorId: string, manifestInput: unknown): Proposal {
    const parsed = parseManifest(manifestInput);
    if (!parsed.ok) throw new ValidationFailed(parsed.issues);
    const m = parsed.manifest;
    this.gate(actorId, 'proposal.submit', {
      kind: 'new_proposal',
      category: m.category,
      amount: m.requestedFunding,
      vendors: m.vendors,
    });
    this.seq += 1;
    const id = `OIP-${m.parcelId.replace('-', '')}-${this.seq.toString().padStart(5, '0')}`;
    const p: Proposal = {
      id,
      proposerId: actorId,
      manifest: m,
      status: 'submitted',
      createdAt: this.now().toISOString(),
      pledges: [],
      lockedAmount: 0,
      releasedAmount: 0,
      milestones: [],
      history: [],
    };
    this.proposals.set(id, p);
    this.record(p, 'proposal.submit', actorId, { category: m.category, parcelId: m.parcelId });
    this.runValidation(p, SYSTEM);
    return structuredClone(p);
  }

  /** The proposer fixes a failed package and resubmits it (new manifest, same id). */
  resubmitProposal(actorId: string, id: string, manifestInput: unknown): Proposal {
    const p = this.mutable(id);
    if (p.proposerId !== actorId) throw new DomainError('NOT_PROPOSER');
    this.requireStatus(p, 'validation_failed');
    const parsed = parseManifest(manifestInput);
    if (!parsed.ok) throw new ValidationFailed(parsed.issues);
    if (parsed.manifest.parcelId !== p.manifest.parcelId)
      throw new DomainError('PARCEL_CHANGE_REQUIRES_NEW_PROPOSAL');
    this.gate(actorId, 'proposal.submit', {
      kind: 'new_proposal',
      category: parsed.manifest.category,
      amount: parsed.manifest.requestedFunding,
      vendors: parsed.manifest.vendors,
    });
    p.manifest = parsed.manifest;
    this.record(p, 'proposal.submit', actorId, { resubmission: true });
    this.runValidation(p, SYSTEM);
    return structuredClone(p);
  }

  /** Re-run validation on demand (e.g. after the catalog or site rules changed). */
  revalidate(actorId: string, id: string): Proposal {
    const p = this.mutable(id);
    this.gate(actorId, 'proposal.validate', { kind: 'proposal', proposal: p });
    this.requireStatus(p, 'validation_failed', 'submitted');
    this.runValidation(p, actorId);
    return structuredClone(p);
  }

  private runValidation(p: Proposal, actorId: string): void {
    const report = validateProposal(p.manifest, {
      site: this.site,
      catalog: this.catalog,
      now: this.now(),
    });
    p.validation = report;
    this.record(p, 'proposal.validate', actorId, {
      passed: report.passed,
      stages: report.stages.map((s) => `${s.stage}:${s.status}`),
      manifestHash: report.manifestHash,
    });
    if (!report.passed) {
      this.setStatus(p, 'validation_failed', actorId);
      return;
    }
    // Preliminary review: shareholders vote. Proposer and conflicted shareholders are excluded.
    const shareholders = [...this.actors.values()].filter((a) => a.roles.includes('shareholder'));
    const excluded = new Set<string>([p.proposerId]);
    for (const a of shareholders) {
      const d = evaluate({
        subject: a,
        action: 'proposal.vote',
        resource: { kind: 'proposal', proposal: p },
        env: this.env(),
      });
      if (!d.allowed) excluded.add(a.id);
    }
    p.vote = openVote(shareholders, this.now(), excluded);
    this.setStatus(p, 'voting', actorId);
  }

  castVote(actorId: string, id: string, choice: Ballot['choice']): Proposal {
    const p = this.mutable(id);
    this.requireStatus(p, 'voting');
    this.gate(actorId, 'proposal.vote', { kind: 'proposal', proposal: p });
    if (!p.vote) throw new DomainError('VOTE_NOT_OPEN');
    try {
      p.vote = castBallot(p.vote, actorId, choice, this.now());
    } catch (e) {
      throw new DomainError((e as Error).message);
    }
    this.record(p, 'proposal.vote', actorId, { choice, weight: p.vote.snapshot[actorId] });
    return structuredClone(p);
  }

  closeVote(actorId: string, id: string): Proposal {
    const p = this.mutable(id);
    this.requireStatus(p, 'voting');
    this.gate(actorId, 'proposal.close_vote', { kind: 'proposal', proposal: p });
    if (!p.vote) throw new DomainError('VOTE_NOT_OPEN');
    if (!canClose(p.vote, this.now())) throw new DomainError('VOTE_STILL_OPEN');
    const result = tally(p.vote);
    p.vote = { ...p.vote, result };
    this.record(p, 'proposal.close_vote', actorId, { ...result });
    this.setStatus(p, result.passed ? 'approved' : 'rejected', actorId, result.reason);
    return structuredClone(p);
  }

  /** Commit funds to an approved proposal (simulated; no real money is handled by this prototype). */
  pledge(actorId: string, id: string, amount: Cents): Proposal {
    const p = this.mutable(id);
    this.requireStatus(p, 'approved');
    if (!Number.isInteger(amount) || amount <= 0) throw new DomainError('INVALID_AMOUNT');
    this.gate(actorId, 'proposal.pledge', { kind: 'proposal', proposal: p, amount });
    const pledged = p.pledges.reduce((s, x) => s + x.amount, 0);
    if (pledged + amount > p.manifest.requestedFunding)
      throw new DomainError('PLEDGE_EXCEEDS_TARGET');
    p.pledges.push({ backerId: actorId, amount, at: this.now().toISOString() });
    this.record(p, 'proposal.pledge', actorId, { amount });
    return structuredClone(p);
  }

  /** Funds move into escrow — not to the company — once the target is fully pledged. */
  async lockCapital(actorId: string, id: string): Promise<Proposal> {
    const p = this.mutable(id);
    this.requireStatus(p, 'approved');
    this.gate(actorId, 'proposal.lock_capital', { kind: 'proposal', proposal: p });
    const pledged = p.pledges.reduce((s, x) => s + x.amount, 0);
    if (pledged !== p.manifest.requestedFunding) throw new DomainError('FUNDING_TARGET_NOT_MET');
    const amounts = p.manifest.milestones.map((m) => m.amount);
    const tx = await this.escrow.lock(p.id, pledged, amounts);
    p.lockedAmount = pledged;
    p.milestones = p.manifest.milestones.map((m, index) => ({ ...m, index, attestations: [] }));
    this.record(p, 'proposal.lock_capital', actorId, { amount: pledged, tx });
    this.setStatus(p, 'capital_locked', actorId);
    return structuredClone(p);
  }

  assignExecutionTeam(
    actorId: string,
    id: string,
    team: Omit<ExecutionTeam, 'assignedBy'>,
  ): Proposal {
    const p = this.mutable(id);
    this.requireStatus(p, 'capital_locked');
    this.gate(actorId, 'proposal.assign_execution_team', { kind: 'proposal', proposal: p });
    const pmRoles = this.effectiveRolesOf(team.projectManagerId);
    if (!pmRoles.includes('operations_manager'))
      throw new DomainError('PROJECT_MANAGER_NOT_QUALIFIED');
    if (team.projectManagerId === p.proposerId)
      throw new DomainError('SOD_PROPOSER_CANNOT_MANAGE_EXECUTION');
    const procurement = this.getActor(team.procurementLeadId);
    if (!procurement.attributes.identityVerified)
      throw new DomainError('PROCUREMENT_LEAD_UNVERIFIED');
    if (team.procurementLeadId === p.proposerId)
      throw new DomainError('SOD_PROPOSER_CANNOT_PROCURE');
    if (p.manifest.category.startsWith('commercial_') && !team.marketingLeadId)
      throw new DomainError('MARKETING_LEAD_REQUIRED');
    if (!team.contractorAgency.trim()) throw new DomainError('CONTRACTOR_AGENCY_REQUIRED');
    p.executionTeam = { ...team, assignedBy: actorId };
    this.record(p, 'proposal.assign_execution_team', actorId, { ...team });
    return structuredClone(p);
  }

  /** Founder / board confirm that the complete execution management is in place. */
  confirmReadiness(actorId: string, id: string): Proposal {
    const p = this.mutable(id);
    this.requireStatus(p, 'capital_locked');
    if (!p.executionTeam) throw new DomainError('EXECUTION_TEAM_MISSING');
    this.gate(actorId, 'proposal.confirm_readiness', { kind: 'proposal', proposal: p });
    p.readinessConfirmedBy = actorId;
    this.record(p, 'proposal.confirm_readiness', actorId);
    this.setStatus(p, 'in_execution', actorId);
    return structuredClone(p);
  }

  private currentMilestone(p: Proposal, index: number) {
    const next = p.milestones.findIndex((m) => !m.releasedAt);
    if (next === -1) throw new DomainError('ALL_MILESTONES_RELEASED');
    if (index !== next)
      throw new DomainError('MILESTONE_OUT_OF_ORDER', `Next milestone is #${next}`);
    const m = p.milestones[index];
    if (!m) throw new DomainError('MILESTONE_NOT_FOUND');
    return m;
  }

  attestMilestone(
    actorId: string,
    id: string,
    index: number,
    role: Role,
    evidenceUri: string,
  ): Proposal {
    const p = this.mutable(id);
    this.requireStatus(p, 'in_execution');
    const m = this.currentMilestone(p, index);
    this.gate(actorId, 'milestone.attest', {
      kind: 'proposal',
      proposal: p,
      milestoneIndex: index,
      attestationRole: role,
    });
    if (m.attestations.some((a) => a.role === role))
      throw new DomainError('ATTESTATION_ROLE_ALREADY_GIVEN');
    if (!evidenceUri.trim()) throw new DomainError('EVIDENCE_URI_REQUIRED');
    m.attestations.push({ role, actorId, at: this.now().toISOString(), evidenceUri });
    this.record(p, 'milestone.attest', actorId, { index, role, evidenceUri });
    return structuredClone(p);
  }

  async releaseMilestone(actorId: string, id: string, index: number): Promise<Proposal> {
    const p = this.mutable(id);
    this.requireStatus(p, 'in_execution');
    const m = this.currentMilestone(p, index);
    this.gate(actorId, 'milestone.release', {
      kind: 'proposal',
      proposal: p,
      milestoneIndex: index,
    });
    const missing = m.requiredAttestations.filter((r) => !m.attestations.some((a) => a.role === r));
    if (missing.length) throw new DomainError('ATTESTATIONS_MISSING', missing.join(', '));
    const tx = await this.escrow.release(p.id, index);
    m.releasedAt = this.now().toISOString();
    m.releasedBy = actorId;
    p.releasedAmount += m.amount;
    this.record(p, 'milestone.release', actorId, { index, amount: m.amount, tx });
    if (p.milestones.every((x) => x.releasedAt)) {
      this.setStatus(p, 'completed', actorId);
      this.recordCompletionEvidence(p);
    }
    return structuredClone(p);
  }

  /** Completing a capability project produces the evidence that unlocks the capability. */
  private recordCompletionEvidence(p: Proposal): void {
    const type = CATEGORY_COMPLETION_EVIDENCE[p.manifest.category];
    const last = p.milestones.at(-1);
    const inspector = last?.attestations.find((a) => a.role === 'inspector');
    if (!type || !inspector) return;
    this.evSeq += 1;
    const ev: Evidence = {
      id: `EV-${this.evSeq.toString().padStart(4, '0')}`,
      type,
      attestedBy: inspector.actorId,
      issuedAt: this.now().toISOString(),
      validUntil: new Date(this.now().getTime() + 365 * 24 * 3600 * 1000).toISOString(),
      uri: inspector.evidenceUri,
      sourceProposalId: p.id,
    };
    this.evidence.push(ev);
    this.ledger.append({
      at: ev.issuedAt,
      type: 'evidence.attested',
      actorId: inspector.actorId,
      subjectId: ev.id,
      data: { type, sourceProposalId: p.id, contributor: p.proposerId },
    });
    this.syncReadiness(inspector.actorId);
  }

  async cancel(actorId: string, id: string, reason: string): Promise<Proposal> {
    const p = this.mutable(id);
    this.requireStatus(
      p,
      'submitted',
      'validation_failed',
      'voting',
      'approved',
      'capital_locked',
      'in_execution',
    );
    this.gate(actorId, 'proposal.cancel', { kind: 'proposal', proposal: p });
    let tx: string | undefined;
    if (p.lockedAmount > 0) tx = await this.escrow.refund(p.id);
    this.record(p, 'proposal.cancel', actorId, {
      reason,
      refunded: p.lockedAmount - p.releasedAmount,
      ...(tx ? { tx } : {}),
    });
    this.setStatus(p, 'cancelled', actorId, reason);
    return structuredClone(p);
  }

  /** Independent audit: re-checks money flows and separation of duties from the immutable history. */
  audit(actorId: string, id: string) {
    const p = this.mutable(id);
    this.gate(actorId, 'proposal.audit', { kind: 'proposal', proposal: p });
    const findings: string[] = [];
    const releasedSum = p.milestones.filter((m) => m.releasedAt).reduce((s, m) => s + m.amount, 0);
    if (releasedSum !== p.releasedAmount) findings.push('RELEASED_AMOUNT_MISMATCH');
    if (p.releasedAmount > p.lockedAmount) findings.push('RELEASED_MORE_THAN_LOCKED');
    for (const m of p.milestones) {
      if (m.releasedBy && m.attestations.some((a) => a.actorId === m.releasedBy))
        findings.push(`SOD_BREACH_MILESTONE_${m.index}`);
      if (m.releasedBy === p.proposerId) findings.push(`PROPOSER_RELEASED_${m.index}`);
    }
    const chain = this.ledger.all().length ? Ledger.verify(this.ledger.all()) : { valid: true };
    if (!chain.valid) findings.push('LEDGER_CHAIN_BROKEN');
    this.record(p, 'proposal.audit', actorId, { findings });
    return { proposalId: p.id, clean: findings.length === 0, findings, ledgerValid: chain.valid };
  }

  // ------------------------------------------------------------------ sensitive operations

  requestFootageAccess(actorId: string, purpose: string, caseId: string) {
    this.gate(actorId, 'surveillance.footage.view', { kind: 'surveillance', purpose, caseId });
    const at = this.now();
    this.ledger.append({
      at: at.toISOString(),
      type: 'surveillance.footage.access',
      actorId,
      subjectId: caseId,
      data: { purpose },
    });
    return {
      grantId: `FOOT-${this.ledger.all().length}`,
      expiresAt: new Date(at.getTime() + 60 * 60 * 1000).toISOString(),
    };
  }

  startPentest(actorId: string, target: string) {
    this.gate(actorId, 'security.pentest.run', {
      kind: 'pentest',
      target,
      authorizations: this.pentestAuthorizations,
    });
    this.ledger.append({
      at: this.now().toISOString(),
      type: 'security.pentest.started',
      actorId,
      subjectId: target,
      data: {},
    });
    return { target, startedAt: this.now().toISOString() };
  }
}
