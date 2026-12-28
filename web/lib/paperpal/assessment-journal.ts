// Pure parts of the quiz and tutor action journal (assessment-store.ts).
//
// The store keeps one localStorage record per action under a key prefix,
// plus an optional checkpoint that covers the records it compacted. These
// helpers scan the records and replay them, so the store keeps only the
// retry loop, the cache and the cross-tab locking.

/** One saved action. `base` is the state before the first action. */
export type JournalEntry<S, A> = {
  id: string;
  clock: number;
  action: A;
  base?: S;
};

export type JournalCheckpoint<S> = {
  clock: number;
  state: S;
};

export type JournalScan<E> = {
  /** Every record under the prefix except the checkpoint, valid or not. */
  records: string[];
  /** The valid entries that the checkpoint does not cover, in storage order. */
  entries: E[];
  /** The approximate size of the records, at two bytes for each character. */
  bytes: number;
};

type ReadableStorage = Pick<Storage, "length" | "key" | "getItem">;

/**
 * Read the journal records under `prefix`. `parse` returns the entry for a
 * raw value, or undefined when the value is not a valid entry. An entry is
 * kept only when its record name is `prefix + id`, so a copied value cannot
 * stand in for another record. Records that the checkpoint covers count for
 * `records` and `bytes`, but they are not parsed.
 */
export function scanJournal<E extends { id: string }>(
  storage: ReadableStorage,
  prefix: string,
  checkpointKey: string,
  covered: ReadonlySet<string>,
  parse: (raw: string | null) => E | undefined,
): JournalScan<E> {
  const records: string[] = [];
  const entries: E[] = [];
  let bytes = 0;
  for (let i = 0; i < storage.length; i++) {
    const name = storage.key(i);
    if (!name?.startsWith(prefix) || name === checkpointKey) continue;
    records.push(name);
    const raw = storage.getItem(name);
    bytes += (raw?.length ?? 0) * 2;
    if (covered.has(name)) continue;
    const entry = parse(raw);
    if (entry && name === prefix + entry.id) entries.push(entry);
  }
  return { records, entries, bytes };
}

/** Order entries by clock, then by id, so every tab replays the same order. */
export function journalOrder<S, A>(a: JournalEntry<S, A>, b: JournalEntry<S, A>): number {
  return a.clock - b.clock || a.id.localeCompare(b.id);
}

/**
 * Replay the entries on the start state and return the result.
 *
 * The start state is the checkpoint state, else the `base` of the earliest
 * entry that has one, else `fallback`. An action that makes the reducer
 * throw is skipped, so an obsolete action cannot break the page. The clock
 * is the highest of the checkpoint clock and the last entry clock.
 */
export function replayJournal<S, A>(
  checkpoint: JournalCheckpoint<S> | undefined,
  entries: readonly JournalEntry<S, A>[],
  fallback: S,
  reduce: (state: S, action: A) => S,
): { state: S; clock: number; entries: JournalEntry<S, A>[] } {
  const ordered = [...entries].sort(journalOrder);
  let state = checkpoint?.state ?? ordered.find((e) => e.base !== undefined)?.base ?? fallback;
  for (const entry of ordered) {
    try {
      state = reduce(state, entry.action);
    } catch {
      // An obsolete action cannot break the page.
    }
  }
  const clock = Math.max(checkpoint?.clock ?? 0, ordered.at(-1)?.clock ?? 0);
  return { state, clock, entries: ordered };
}
