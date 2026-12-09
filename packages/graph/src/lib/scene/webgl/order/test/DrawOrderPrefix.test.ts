import { DrawOrderPrefix } from "../DrawOrderPrefix";

describe("a cached pass drawn before the rest of the scene", () => {
  const depths = new Map<string, number>();
  const keyOf = (id: string) => depths.get(id) ?? NaN;
  const capture = () => DrawOrderPrefix.capture(depths.keys(), (id) => id.startsWith("path"), keyOf);

  const requirePrefix = () => {
    const prefix = capture();
    if (!prefix) throw new Error("expected a separated scene");
    return prefix;
  };

  beforeEach(() => {
    depths.clear();
    for (const [rank, id] of ["path-a", "path-b", "label", "group"].entries()) depths.set(id, 2 * rank);
  });

  it("only accepts a nonempty prefix strictly below the rest", () => {
    const prefix = requirePrefix();
    expect(prefix.participates("path-a")).toBe(true);
    expect(prefix.participates("group")).toBe(false);
    expect(prefix.participates("hidden")).toBeUndefined();
    depths.set("label", 2);
    expect(capture()).toBeUndefined();
    depths.delete("path-a");
    depths.delete("path-b");
    expect(capture()).toBeUndefined();
  });

  it("stops reading roots as soon as an outside root precedes a participant", () => {
    depths.set("label", -1);
    const read = jest.fn(keyOf);
    expect(DrawOrderPrefix.capture(["label", "path-a", "group"], (id) => id.startsWith("path"), read)).toBeUndefined();
    expect(read.mock.calls.map(([id]) => id)).toEqual(["label", "path-a"]);
  });

  it("updates outside membership before checking all final depths, including a newly visible root", () => {
    const prefix = requirePrefix();
    expect(prefix.setOtherVisible("label", false)).toBe(false);
    expect(prefix.setOtherVisible("new", true)).toBe(true);
    expect(prefix.setOtherVisible("new", true)).toBe(false);
    depths.set("label", -5).set("new", 5).set("path-b", 4);
    expect(prefix.update(["new", "label", "path-b"], keyOf)).toBe("unchanged");
    expect(prefix.participates("label")).toBeUndefined();
    expect(prefix.participates("new")).toBe(false);
    depths.set("path-b", 5.5);
    expect(prefix.update(["path-b"], keyOf)).toBe("interleaved");
  });

  it("compares changed participants with their final neighbours, even when every depth key is relabelled", () => {
    const prefix = requirePrefix();
    depths.set("path-a", 8).set("path-b", 10).set("label", 12).set("group", 14);
    expect(prefix.update(["path-b", "path-a"], keyOf)).toBe("unchanged");
    depths.set("path-a", 11);
    expect(prefix.update(["path-a"], keyOf)).toBe("reordered");
    expect(prefix.update(["path-a"], keyOf)).toBe("unchanged");
  });

  it("retains the lower plan across upper reorders and detects a later boundary crossing from below", () => {
    const prefix = requirePrefix();
    depths.set("label", 8);
    expect(prefix.update(["label"], keyOf)).toBe("unchanged");
    depths.set("path-b", 7);
    expect(prefix.update(["path-b"], keyOf)).toBe("interleaved");
  });

  it("checks a batch crossing from above and ignores roots that were already hidden", () => {
    const prefix = requirePrefix();
    depths.set("hidden", -1);
    expect(prefix.update(["hidden"], keyOf)).toBe("unchanged");
    depths.set("group", 1);
    expect(prefix.update(["group", "path-a"], keyOf)).toBe("interleaved");
  });

  it("agrees with a full sort across successive single moves and simultaneous moves of both sets", () => {
    const ids = ["path-a", "path-b", "path-c", "path-d", "note", "panel", "group"];
    const lower = ids.slice(0, 4);
    const freshOrder = () => [...lower].sort((a, b) => keyOf(a) - keyOf(b));
    let seed = 127;
    const random = (limit: number) => {
      seed = (seed * 1664525 + 1013904223) % 2 ** 32;
      return seed % limit;
    };
    for (let run = 0; run < 40; run++) {
      depths.clear();
      ids.forEach((id, rank) => depths.set(id, rank * 100 + rank));
      const prefix = requirePrefix();
      const visibleOthers = new Set(ids.slice(lower.length));
      for (let step = 0; step < 20; step++) {
        const before = freshOrder();
        const moved = new Set<string>();
        const writes = 1 + random(3);
        for (let i = 0; i < writes; i++) {
          const rank = random(ids.length);
          const id = ids[rank];
          moved.add(id);
          if (rank >= lower.length && random(3) === 0) {
            if (!visibleOthers.delete(id)) visibleOthers.add(id);
            prefix.setOtherVisible(id, visibleOthers.has(id));
          }
          let band: number;
          if (step >= 12) band = random(ids.length);
          else band = rank < lower.length ? random(4) : 4 + random(3);
          depths.set(id, band * 100 + rank);
        }
        const after = freshOrder();
        const separated = [...visibleOthers].every((id) => keyOf(id) > keyOf(after[after.length - 1]));
        let expected = "interleaved";
        if (separated) expected = before.some((id, i) => after[i] !== id) ? "reordered" : "unchanged";
        expect(prefix.update([...moved], keyOf)).toBe(expected);
        if (!separated) break;
      }
    }
  });
});
