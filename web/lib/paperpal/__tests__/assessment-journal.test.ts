import { describe, expect, it, vi } from "vitest";
import { type JournalEntry, replayJournal, scanJournal } from "../assessment-journal";

type Entry = JournalEntry<number[], number>;

function storageOf(items: Record<string, string>): Pick<Storage, "length" | "key" | "getItem"> {
  const names = Object.keys(items);
  return {
    length: names.length,
    key: (i) => names[i] ?? null,
    getItem: (name) => items[name] ?? null,
  };
}

const parseEntry = (raw: string | null): Entry | undefined => {
  try {
    const v = JSON.parse(raw ?? "null");
    return v && typeof v.id === "string" && typeof v.clock === "number" ? v : undefined;
  } catch {
    return undefined;
  }
};

const P = "paperpal:v3:quiz:";
const CK = P + "checkpoint";
const rec = (id: string, clock: number, action = 1) => JSON.stringify({ id, clock, action });

describe("scanJournal", () => {
  it("keeps valid entries under the prefix and skips the checkpoint and other keys", () => {
    const s = storageOf({
      [P + "a"]: rec("a", 1),
      [CK]: "{}",
      "paperpal:v3:other:b": rec("b", 2),
      unrelated: "x",
    });
    const r = scanJournal(s, P, CK, new Set(), parseEntry);
    expect(r.recordKeys).toEqual([P + "a"]);
    expect(r.entries.map((e) => e.id)).toEqual(["a"]);
  });

  it("lists the keys of malformed records but does not return their entries", () => {
    const s = storageOf({ [P + "a"]: "{bad", [P + "b"]: rec("b", 1) });
    const r = scanJournal(s, P, CK, new Set(), parseEntry);
    expect(r.recordKeys).toEqual([P + "a", P + "b"]);
    expect(r.entries.map((e) => e.id)).toEqual(["b"]);
  });

  it("skips an entry whose id does not match its record name", () => {
    const s = storageOf({ [P + "copy"]: rec("original", 1) });
    const r = scanJournal(s, P, CK, new Set(), parseEntry);
    expect(r.recordKeys).toEqual([P + "copy"]);
    expect(r.entries).toEqual([]);
  });

  it("counts covered records without parsing them", () => {
    const parse = vi.fn(parseEntry);
    const s = storageOf({ [P + "a"]: rec("a", 1), [P + "b"]: rec("b", 2) });
    const r = scanJournal(s, P, CK, new Set([P + "a"]), parse);
    expect(r.recordKeys).toEqual([P + "a", P + "b"]);
    expect(r.entries.map((e) => e.id)).toEqual(["b"]);
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it("counts two bytes for each character of every record", () => {
    const a = rec("a", 1);
    const s = storageOf({ [P + "a"]: a, [P + "z"]: "{bad", [CK]: "x".repeat(100) });
    expect(scanJournal(s, P, CK, new Set(), parseEntry).bytes).toBe((a.length + 4) * 2);
  });

  it("reads each record once, so a record that changes during the scan stays consistent", () => {
    const a = rec("a", 1, 7);
    let reads = 0;
    const s = {
      length: 1,
      key: () => P + "a",
      // Another tab deletes the record after the first read.
      getItem: () => (reads++ === 0 ? a : null),
    };
    const r = scanJournal(s, P, CK, new Set(), parseEntry);
    expect(r.bytes).toBe(a.length * 2);
    expect(r.entries).toEqual([{ id: "a", clock: 1, action: 7 }]);
    expect(reads).toBe(1);
  });

  it("skips a null key from storage", () => {
    const s = { length: 1, key: () => null, getItem: () => null };
    expect(scanJournal(s, P, CK, new Set(), parseEntry)).toEqual({ recordKeys: [], entries: [], bytes: 0 });
  });
});

describe("replayJournal", () => {
  const push = (state: number[], action: number) => [...state, action];

  it("replays the entries in clock order on the fallback state", () => {
    const r = replayJournal<number[], number>(
      undefined,
      [{ id: "x", clock: 2, action: 2 }, { id: "y", clock: 1, action: 1 }],
      [0],
      push,
    );
    expect(r).toEqual({ state: [0, 1, 2], clock: 2 });
  });

  it("replays entries with the same clock in id order", () => {
    const r = replayJournal<number[], number>(
      undefined,
      [
        { id: "b", clock: 2, action: 20 },
        { id: "c", clock: 1, action: 10 },
        { id: "a", clock: 2, action: 21 },
      ],
      [],
      push,
    );
    expect(r.state).toEqual([10, 21, 20]);
  });

  it("does not change the order of the input list", () => {
    const input: Entry[] = [{ id: "x", clock: 2, action: 2 }, { id: "y", clock: 1, action: 1 }];
    replayJournal(undefined, input, [], push);
    expect(input.map((e) => e.id)).toEqual(["x", "y"]);
  });

  it("starts from the checkpoint state when there is a checkpoint", () => {
    const r = replayJournal<number[], number>(
      { clock: 5, state: [9] },
      [{ id: "a", clock: 6, action: 6, base: [100] }],
      [0],
      push,
    );
    expect(r.state).toEqual([9, 6]);
  });

  it("starts from the base of the earliest entry that has one", () => {
    const r = replayJournal<number[], number>(
      undefined,
      [
        { id: "late", clock: 3, action: 3, base: [30] },
        { id: "early", clock: 2, action: 2, base: [20] },
        { id: "first", clock: 1, action: 1 },
      ],
      [0],
      push,
    );
    expect(r.state).toEqual([20, 1, 2, 3]);
  });

  it("skips an action that makes the reducer throw", () => {
    const reduce = (state: number[], action: number) => {
      if (action < 0) throw new Error("obsolete");
      return [...state, action];
    };
    const r = replayJournal<number[], number>(
      undefined,
      [{ id: "a", clock: 1, action: 1 }, { id: "b", clock: 2, action: -1 }, { id: "c", clock: 3, action: 3 }],
      [],
      reduce,
    );
    expect(r.state).toEqual([1, 3]);
  });

  it("uses the higher of the checkpoint clock and the last entry clock", () => {
    expect(replayJournal({ clock: 9, state: [] }, [{ id: "a", clock: 4, action: 1 }], [], push).clock).toBe(9);
    expect(replayJournal({ clock: 2, state: [] }, [{ id: "a", clock: 4, action: 1 }], [], push).clock).toBe(4);
    expect(replayJournal(undefined, [], [], push)).toEqual({ state: [], clock: 0 });
  });
});
