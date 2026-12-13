import { describe, expect, it } from 'vitest';
import { canClose, castBallot, GENESIS_HASH, Ledger, openVote, tally } from '../src/index.js';
import { mkActor, NOW } from './helpers.js';

const holders = [
  mkActor('a', ['shareholder'], { shares: 60 }),
  mkActor('b', ['shareholder'], { shares: 30 }),
  mkActor('c', ['shareholder'], { shares: 10 }),
  mkActor('z', ['shareholder'], { shares: 0 }),
];

describe('share-weighted voting', () => {
  it('snapshots shares and excludes the proposer', () => {
    const v = openVote(holders, NOW, new Set(['c']));
    expect(v.snapshot).toEqual({ a: 60, b: 30 });
    expect(v.eligibleWeight).toBe(90);
  });

  it('passes with quorum and strict majority', () => {
    let v = openVote(holders, NOW, new Set());
    v = castBallot(v, 'a', 'yes', NOW);
    v = castBallot(v, 'b', 'no', NOW);
    const r = tally(v);
    expect(r).toMatchObject({ passed: true, yes: 60, no: 30, reason: 'APPROVED' });
  });

  it('fails without quorum and on a tie', () => {
    let v = openVote(holders, NOW, new Set());
    v = castBallot(v, 'c', 'yes', NOW);
    expect(tally(v).reason).toBe('QUORUM_NOT_REACHED');
    let t = openVote(
      [mkActor('x', ['shareholder'], { shares: 5 }), mkActor('y', ['shareholder'], { shares: 5 })],
      NOW,
      new Set(),
    );
    t = castBallot(t, 'x', 'yes', NOW);
    t = castBallot(t, 'y', 'no', NOW);
    expect(tally(t)).toMatchObject({ passed: false, reason: 'MAJORITY_NOT_REACHED' });
    expect(tally(openVote([], NOW, new Set())).reason).toBe('NO_ELIGIBLE_VOTERS');
  });

  it('abstentions count towards quorum, not approval', () => {
    let v = openVote(holders, NOW, new Set());
    v = castBallot(v, 'a', 'abstain', NOW);
    v = castBallot(v, 'c', 'yes', NOW);
    expect(tally(v)).toMatchObject({ passed: true, approval: 1, participation: 0.7 });
  });

  it('rejects double votes, outsiders and late ballots', () => {
    let v = openVote(holders, NOW, new Set(['c']));
    v = castBallot(v, 'a', 'yes', NOW);
    expect(() => castBallot(v, 'a', 'no', NOW)).toThrow('ALREADY_VOTED');
    expect(() => castBallot(v, 'c', 'no', NOW)).toThrow('VOTER_NOT_IN_SNAPSHOT');
    expect(() => castBallot(v, 'b', 'no', new Date(v.closesAt))).toThrow('VOTE_PERIOD_ENDED');
    expect(() => castBallot({ ...v, result: tally(v) }, 'b', 'no', NOW)).toThrow('VOTE_CLOSED');
  });

  it('closes early only when everyone voted', () => {
    let v = openVote(holders, NOW, new Set());
    v = castBallot(v, 'a', 'yes', NOW);
    expect(canClose(v, NOW)).toBe(false);
    expect(canClose(v, new Date(v.closesAt))).toBe(true);
    v = castBallot(castBallot(v, 'b', 'yes', NOW), 'c', 'no', NOW);
    expect(canClose(v, NOW)).toBe(true);
  });
});

describe('hash-chained ledger', () => {
  it('chains entries and detects tampering', () => {
    const l = new Ledger();
    expect(l.head()).toBe(GENESIS_HASH);
    l.append({ at: NOW.toISOString(), type: 'a', actorId: 'x', data: { n: 1 } });
    l.append({ at: NOW.toISOString(), type: 'b', actorId: 'y', data: { n: 2 } });
    expect(Ledger.verify(l.all())).toEqual({ valid: true });
    const forged = l.all().map((e) => ({ ...e }));
    forged[0] = { ...forged[0]!, data: { n: 999 } };
    expect(Ledger.verify(forged)).toEqual({ valid: false, brokenAt: 0 });
    const reordered = [l.all()[1]!, l.all()[0]!];
    expect(Ledger.verify(reordered).valid).toBe(false);
  });
});
