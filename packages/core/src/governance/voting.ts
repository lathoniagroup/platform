import { CONSTITUTION, hoursToMs } from '../config.js';
import type { Actor, Ballot, VoteResult, VoteState } from '../types.js';

export function openVote(
  shareholders: readonly Actor[],
  now: Date,
  excludeIds: ReadonlySet<string>,
): VoteState {
  const snapshot: Record<string, number> = {};
  for (const a of shareholders) {
    if (excludeIds.has(a.id) || a.attributes.shares <= 0) continue;
    snapshot[a.id] = a.attributes.shares;
  }
  const eligibleWeight = Object.values(snapshot).reduce((s, w) => s + w, 0);
  return {
    opensAt: now.toISOString(),
    closesAt: new Date(now.getTime() + hoursToMs(CONSTITUTION.voting.durationHours)).toISOString(),
    snapshot,
    eligibleWeight,
    ballots: [],
  };
}

export function castBallot(
  vote: VoteState,
  actorId: string,
  choice: Ballot['choice'],
  now: Date,
): VoteState {
  if (vote.result) throw new Error('VOTE_CLOSED');
  if (now.getTime() >= new Date(vote.closesAt).getTime()) throw new Error('VOTE_PERIOD_ENDED');
  const weight = vote.snapshot[actorId];
  if (!weight) throw new Error('VOTER_NOT_IN_SNAPSHOT');
  if (vote.ballots.some((b) => b.actorId === actorId)) throw new Error('ALREADY_VOTED');
  return {
    ...vote,
    ballots: [...vote.ballots, { actorId, choice, weight, at: now.toISOString() }],
  };
}

export function tally(vote: VoteState): VoteResult {
  let yes = 0;
  let no = 0;
  let abstain = 0;
  for (const b of vote.ballots) {
    if (b.choice === 'yes') yes += b.weight;
    else if (b.choice === 'no') no += b.weight;
    else abstain += b.weight;
  }
  const participation = vote.eligibleWeight > 0 ? (yes + no + abstain) / vote.eligibleWeight : 0;
  const approval = yes + no > 0 ? yes / (yes + no) : 0;
  const { quorum, approvalThreshold } = CONSTITUTION.voting;
  let passed = false;
  let reason: string;
  if (vote.eligibleWeight === 0) reason = 'NO_ELIGIBLE_VOTERS';
  else if (participation < quorum) reason = 'QUORUM_NOT_REACHED';
  else if (approval <= approvalThreshold) reason = 'MAJORITY_NOT_REACHED';
  else {
    passed = true;
    reason = 'APPROVED';
  }
  return { passed, yes, no, abstain, participation, approval, reason };
}

/** A vote can close early once every eligible share has voted, otherwise only after closesAt. */
export function canClose(vote: VoteState, now: Date): boolean {
  const voted = vote.ballots.reduce((s, b) => s + b.weight, 0);
  return voted >= vote.eligibleWeight || now.getTime() >= new Date(vote.closesAt).getTime();
}
