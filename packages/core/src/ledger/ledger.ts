import { createHash } from 'node:crypto';
import { stableStringify } from '../validation/pipeline.js';
import type { LedgerEntry } from '../types.js';

export const GENESIS_HASH = '0'.repeat(64);

function hashEntry(e: Omit<LedgerEntry, 'hash'>): string {
  return createHash('sha256').update(stableStringify(e)).digest('hex');
}

/**
 * Append-only, hash-chained contribution ledger ("Corporate Genesis Ledger").
 * Every entry commits to the previous one, so any tampering is detectable with verify().
 */
export class Ledger {
  private readonly entries: LedgerEntry[] = [];

  append(input: Omit<LedgerEntry, 'seq' | 'prevHash' | 'hash'>): LedgerEntry {
    const prevHash = this.entries.at(-1)?.hash ?? GENESIS_HASH;
    const base = { ...input, seq: this.entries.length, prevHash };
    const entry: LedgerEntry = { ...base, hash: hashEntry(base) };
    this.entries.push(entry);
    return entry;
  }

  all(): readonly LedgerEntry[] {
    return this.entries;
  }

  head(): string {
    return this.entries.at(-1)?.hash ?? GENESIS_HASH;
  }

  static verify(entries: readonly LedgerEntry[]): { valid: boolean; brokenAt?: number } {
    let prev = GENESIS_HASH;
    for (const [i, e] of entries.entries()) {
      const { hash, ...rest } = e;
      if (e.seq !== i || e.prevHash !== prev || hashEntry(rest) !== hash)
        return { valid: false, brokenAt: i };
      prev = hash;
    }
    return { valid: true };
  }
}
