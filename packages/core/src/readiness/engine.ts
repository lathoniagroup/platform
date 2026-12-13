import type {
  Actor,
  CapabilityId,
  CapabilityStatus,
  EnterpriseState,
  Evidence,
  ReadinessSnapshot,
} from '../types.js';
import { ENTERPRISE_STATES } from '../types.js';
import { effectiveRoles } from '../policy/rbac.js';
import { CAPABILITIES, CAPABILITY_BY_ID, STATE_REQUIREMENTS } from './catalog.js';

export interface ReadinessInput {
  actors: readonly Actor[];
  evidence: readonly Evidence[];
  now: Date;
  siteJurisdiction: string;
}

function evidenceValid(e: Evidence, now: Date): boolean {
  return !e.revoked && new Date(e.validUntil).getTime() > now.getTime();
}

/**
 * Organizational Readiness Engine.
 * Computes which capabilities are unlocked from first principles (people + evidence), then derives
 * the enterprise state. Nothing is cached: if a requirement lapses the capability re-locks.
 */
export function computeReadiness(input: ReadinessInput): ReadinessSnapshot {
  const ctx = { now: input.now, siteJurisdiction: input.siteJurisdiction };
  const roleCounts = new Map<string, number>();
  for (const a of input.actors) {
    // Sanctions-blocked or unscreened people never count towards organizational readiness.
    if (!a.attributes.sanctionsScreened) continue;
    for (const r of effectiveRoles(a, ctx)) roleCounts.set(r, (roleCounts.get(r) ?? 0) + 1);
  }
  const validEvidence = new Set(
    input.evidence.filter((e) => evidenceValid(e, input.now)).map((e) => e.type),
  );

  const statuses = new Map<CapabilityId, CapabilityStatus>();
  const visiting = new Set<CapabilityId>();

  const evaluate = (id: CapabilityId): CapabilityStatus => {
    const cached = statuses.get(id);
    if (cached) return cached;
    if (visiting.has(id)) throw new Error(`Capability dependency cycle at ${id}`);
    visiting.add(id);
    const def = CAPABILITY_BY_ID.get(id);
    if (!def) throw new Error(`Unknown capability ${id}`);
    const missing: string[] = [];
    for (const req of def.requires.roles ?? []) {
      const have = roleCounts.get(req.role) ?? 0;
      if (have < req.count) missing.push(`role:${req.role}(${have}/${req.count})`);
    }
    for (const dep of def.requires.capabilities ?? []) {
      if (!evaluate(dep).unlocked) missing.push(`capability:${dep}`);
    }
    for (const ev of def.requires.evidence ?? []) {
      if (!validEvidence.has(ev)) missing.push(`evidence:${ev}`);
    }
    const status: CapabilityStatus = { id, unlocked: missing.length === 0, missing };
    visiting.delete(id);
    statuses.set(id, status);
    return status;
  };

  for (const c of CAPABILITIES) evaluate(c.id);
  const capabilities = Object.fromEntries(statuses) as Record<CapabilityId, CapabilityStatus>;

  // State = last state in order whose cumulative requirements all hold.
  let state: EnterpriseState = 'Genesis';
  let nextState: ReadinessSnapshot['nextState'];
  for (const s of ENTERPRISE_STATES) {
    const missing = STATE_REQUIREMENTS[s].filter((c) => !capabilities[c].unlocked);
    if (missing.length === 0 && !nextState) {
      state = s;
    } else if (!nextState) {
      nextState = {
        state: s,
        missing: cumulativeMissing(s, capabilities),
      };
    }
  }
  return { state, capabilities, nextState, computedAt: input.now.toISOString() };
}

function cumulativeMissing(
  target: EnterpriseState,
  caps: Record<CapabilityId, CapabilityStatus>,
): CapabilityId[] {
  const idx = ENTERPRISE_STATES.indexOf(target);
  return ENTERPRISE_STATES.slice(0, idx + 1)
    .flatMap((s) => STATE_REQUIREMENTS[s])
    .filter((c) => !caps[c].unlocked);
}

export function unlockedSet(snapshot: ReadinessSnapshot): Set<CapabilityId> {
  return new Set(
    (Object.values(snapshot.capabilities) as CapabilityStatus[])
      .filter((c) => c.unlocked)
      .map((c) => c.id),
  );
}

export interface ReadinessChange {
  capability: CapabilityId;
  from: boolean;
  to: boolean;
}

/** Diff two snapshots: used to write lock/unlock events to the ledger. */
export function diffReadiness(
  before: ReadinessSnapshot,
  after: ReadinessSnapshot,
): { changes: ReadinessChange[]; stateChanged: boolean } {
  const changes: ReadinessChange[] = [];
  for (const id of Object.keys(after.capabilities) as CapabilityId[]) {
    const a = before.capabilities[id]?.unlocked ?? false;
    const b = after.capabilities[id].unlocked;
    if (a !== b) changes.push({ capability: id, from: a, to: b });
  }
  return { changes, stateChanged: before.state !== after.state };
}
