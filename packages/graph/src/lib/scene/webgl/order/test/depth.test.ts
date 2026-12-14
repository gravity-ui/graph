import { DEPTH_INDICES, SceneDepth, depthOf, subBitsFor } from "../depth";

function expectOrdered(depth: SceneDepth, ids: string[]): void {
  const keys = ids.map((id) => depth.keyOf(id));
  expect(keys).toEqual([...new Set(keys)].sort((a, b) => a - b));
}

describe("SceneDepth", () => {
  it("orders by zIndex band, then by order", () => {
    const depth = new SceneDepth();
    depth.set("block", 200, 1);
    depth.set("line", 100, 2);
    depth.set("block2", 200, 3);
    expect(depth.keyOf("line")).toBeLessThan(depth.keyOf("block"));
    expect(depth.keyOf("block")).toBeLessThan(depth.keyOf("block2"));
  });

  it("moves an element between bands and renumbers only what changed", () => {
    const depth = new SceneDepth();
    depth.set("a", 200, 1);
    depth.set("b", 200, 2);
    depth.set("line", 100, 3);
    depth.takeChanged();
    depth.set("a", 50, 1); // lowered under the connections: a new lowest band
    expect(depth.keyOf("a")).toBeLessThan(depth.keyOf("line"));
    expect(depth.takeChanged()).toEqual(["a"]);
    expectOrdered(depth, ["a", "line", "b"]);
  });

  it("raises to the end of the band", () => {
    const depth = new SceneDepth();
    depth.set("a", 200, 1);
    depth.set("b", 200, 2);
    depth.set("a", 200, 3);
    expect(depth.keyOf("a")).toBeGreaterThan(depth.keyOf("b"));
  });
});

describe("SceneDepth atomicity and bulk load", () => {
  it("moves only the raised owner across sparse bands and restores its place", () => {
    const depth = new SceneDepth();
    for (let z = -8; z < 8; z++) depth.set(String(z), z * 1e6, z);
    depth.set("x", -1e6, 100);
    depth.takeChanged();
    for (const z of [1e9, -1e6]) {
      depth.set("x", z, 100);
      expect(depth.takeChanged()).toEqual(["x"]);
      expect(depth.keyOf("x")).toBeGreaterThan(depth.keyOf("-1"));
      if (z > 0) expect(depth.keyOf("x")).toBeGreaterThan(depth.keyOf("7"));
      else expect(depth.keyOf("x")).toBeLessThan(depth.keyOf("0"));
    }
  });

  it("keeps a large band ordered between its neighbouring bands and moves just the raised key", () => {
    const depth = new SceneDepth();
    depth.set("below", 50, 0);
    depth.set("above", 200, 1);
    for (let i = 0; i < 20000; i++) depth.set(`line${i}`, 100, i);
    expect(depth.takeChanged()).toHaveLength(20002);
    expectOrdered(depth, ["below", ...Array.from({ length: 20000 }, (_, i) => `line${i}`), "above"]);
    depth.set("line0", 100, 20000);
    expectOrdered(depth, ["below", "line1", "line19999", "line0", "above"]);
    expect(depth.takeChanged()).toEqual(["line0"]);
    depth.set("line0", 201, 20000);
    expectOrdered(depth, ["line19999", "above", "line0"]);
    expect(depth.takeChanged()).toEqual(["line0"]);
  });

  it("lists the elements whose own zIndex or order was set, not the ones a renumbering moved", () => {
    const depth = new SceneDepth();
    depth.set("a", 200, 1);
    depth.set("b", 200, 2);
    depth.set("c", 200, 3);
    expect(depth.takeSet().sort()).toEqual(["a", "b", "c"]);
    depth.takeChanged();
    // Force a compact relayout before a move within the full key space. Only a got a new order.
    depth.setSubCount("a", 2 ** 21);
    depth.takeChanged();
    depth.set("d", 200, 4);
    depth.takeSet();
    depth.takeChanged();
    depth.set("a", 200, 5);
    expect(new Set(depth.takeChanged())).toEqual(new Set(["a", "b", "c", "d"]));
    expect(depth.takeSet()).toEqual(["a"]);
    expect(depth.takeSet()).toEqual([]);
    depth.set("d", 200, 6);
    depth.delete("d");
    expect(depth.takeSet()).toEqual([]);
  });
});

describe("SceneDepth batching", () => {
  it("records changes in O(1) and rebuilds a changed band once per renumber", () => {
    const depth = new SceneDepth();
    const rebuild = jest.spyOn(depth as unknown as { rebuildBand(zIndex: number): void }, "rebuildBand");
    for (let i = 0; i < 10000; i++) depth.set(`e${i}`, 200, i);
    for (let i = 0; i < 10000; i += 2) depth.set(`e${i}`, 200, 10000 + i); // raise every other one
    expect(depth.peekKey("e0")).toBe(0);
    expect(rebuild).not.toHaveBeenCalled();
    expect(depth.takeChanged()).toHaveLength(10000);
    expect(rebuild).toHaveBeenCalledTimes(1);
    expect(depth.keyOf("e0")).toBeGreaterThan(depth.keyOf("e9999"));
    const ordered = Array.from({ length: 10000 }, (_, i) => `e${i < 5000 ? 2 * i + 1 : 2 * (i - 5000)}`);
    expectOrdered(depth, ordered);
    expect(depth.peekKey("e0")).toBe(depth.keyOf("e0"));
    expect(rebuild).toHaveBeenCalledTimes(1);
  });

  it("keeps a released element's key, so setting it back to its place changes nothing", () => {
    const depth = new SceneDepth();
    depth.set("a", 200, 1);
    depth.set("b", 200, 2);
    depth.takeChanged();
    const key = depth.keyOf("b");
    depth.release("b");
    expect(depth.peekKey("b")).toBe(key);
    depth.set("b", 200, 2);
    expect(depth.takeChanged()).toEqual([]);
    expect(depth.keyOf("b")).toBe(key);
    depth.release("b");
    depth.delete("b");
    expect(() => depth.keyOf("b")).toThrow();
  });

  it("moves only the raised owner when its band is retained", () => {
    const depth = new SceneDepth();
    depth.set("line", 100, 1);
    depth.set("a", 200, 2);
    depth.set("b", 200, 3);
    depth.takeChanged();
    depth.set("a", 200, 4);
    expect(depth.takeChanged()).toEqual(["a"]);
    expectOrdered(depth, ["line", "b", "a"]);
  });
});

describe("SceneDepth keys and sub-order width", () => {
  it("retains neighbouring keys when inserting into a free interval or deleting an owner", () => {
    const depth = new SceneDepth();
    depth.set("group", 50, 1);
    depth.set("line", 100, 2);
    depth.set("a", 200, 3);
    depth.set("b", 200, 4);
    depth.takeChanged();
    expectOrdered(depth, ["group", "line", "a", "b"]);
    depth.set("line2", 100, 5);
    expect(depth.takeChanged()).toEqual(["line2"]);
    expectOrdered(depth, ["group", "line", "line2", "a", "b"]);
    depth.delete("group");
    expect(depth.takeChanged()).toEqual([]);
    expectOrdered(depth, ["line", "line2", "a", "b"]);
  });

  it("grows the width from 5 to 7 bits when a root reaches 100 primitives and retains keys that still fit", () => {
    const depth = new SceneDepth();
    depth.set("line", 100, 1);
    depth.set("a", 200, 2);
    depth.set("b", 200, 3);
    for (const id of ["line", "a", "b"]) depth.setSubCount(id, 5);
    depth.takeChanged();
    expect(depth.subBits).toBe(5);
    depth.setSubCount("a", 100);
    // The existing labels fit at the new sub-order width.
    expect(depth.takeChanged()).toEqual([]);
    expect(depth.subBits).toBe(7);
    expectOrdered(depth, ["line", "a", "b"]);
    depth.setSubCount("b", 128);
    depth.takeChanged();
    expect(depth.subBits).toBe(7);
    depth.setSubCount("b", 129);
    depth.takeChanged();
    expect(depth.subBits).toBe(8);
    // It follows the widest root down again once the wide ones shrink or leave.
    depth.delete("b");
    depth.setSubCount("a", 32);
    depth.takeChanged();
    expect(depth.subBits).toBe(5);
    expectOrdered(depth, ["line", "a"]);
  });

  it("computes one width for a frame that both grows a root and adds roots", () => {
    const depth = new SceneDepth();
    const compute = jest.spyOn(depth as unknown as { computeWidth(): number }, "computeWidth");
    depth.set("a", 200, 1);
    depth.setSubCount("a", 5);
    depth.takeChanged();
    compute.mockClear();
    depth.setSubCount("a", 100);
    for (let i = 0; i < 10; i++) {
      depth.set(`n${i}`, 200, 10 + i);
      depth.setSubCount(`n${i}`, 40);
    }
    expect(compute).not.toHaveBeenCalled();
    expect(depth.takeChanged()).toHaveLength(10);
    expect(compute).toHaveBeenCalledTimes(1);
    expect(depth.subBits).toBe(7);
    depth.keyOf("n9");
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it.each([8192, 8193, 10000])("retains keys across port and LOD changes at %i roots", (size) => {
    const depth = new SceneDepth();
    for (let i = 0; i < size; i++) depth.set(String(i), 0, i);
    depth.setSubCount("1", 512);
    depth.takeChanged();
    for (const count of [513, 512, 513]) {
      depth.setSubCount("1", count);
      expect(depth.takeChanged()).toEqual([]);
      expect(depth.stride).toBeGreaterThanOrEqual(count);
      expect((depth.keyOf(String(size - 1)) + 1) * depth.stride).toBeLessThanOrEqual(DEPTH_INDICES);
    }
    depth.set("new", 0, 1.5);
    depth.takeChanged();
    expect(depth.keyOf("1") * depth.stride + 512).toBeLessThan(depth.keyOf("new") * depth.stride);
    depth.delete("new");
    depth.setSubCount("1", 1);
    expectOrdered(depth, ["0", "1", "2"]);
    expect(depth.stride).toBe(32);
  });

  it("keeps an insertion gap when the rounded stride would force compaction", () => {
    const depth = new SceneDepth();
    for (let i = 0; i < 8192; i++) depth.set(String(i), 0, i);
    depth.setSubCount("0", 512);
    depth.takeChanged();
    depth.set("first", -1, 0);
    depth.takeChanged();
    depth.delete("first");
    depth.takeChanged();
    depth.setSubCount("0", 513);
    expect(depth.takeChanged()).toEqual([]);
    expect(depth.stride).toBe(1023);
    expect(depth.keyOf("8191") * depth.stride + 512).toBeLessThan(DEPTH_INDICES);
  });

  it.each([838, 1100, 2048])("keeps spare space around a replayed owner of size %i", (count) => {
    const depth = new SceneDepth();
    for (let i = 0; i < 10000; i++) depth.set(String(i), 0, i);
    depth.setSubCount("0", count);
    depth.takeChanged();
    for (const size of [count + 1, count, count + 1]) {
      depth.setSubCount("0", size);
      expect(depth.takeChanged()).toEqual([]);
      expect((depth.keyOf("1") - depth.keyOf("0")) * depth.stride).toBeGreaterThanOrEqual(size);
    }
    depth.set("first", -1, 0);
    expect(depth.takeChanged()).toEqual(["first"]);
    depth.delete("first");
    depth.set("0", 1, 0);
    expect(depth.takeChanged()).toEqual(["0"]);
    expect(depth.keyOf("0") * depth.stride + count + 1).toBeLessThanOrEqual(DEPTH_INDICES);
    depth.delete("0");
    depth.renumber();
    expect(depth.stride).toBe(32);
  });

  it.each([0, 4999, 9998])("moves just the colliding neighbour when root %i grows in an existing scene", (i) => {
    const depth = new SceneDepth();
    for (let j = 0; j < 10000; j++) depth.set(String(j), 0, j);
    const id = String(i);
    depth.setSubCount(id, 512);
    depth.takeChanged();
    depth.setSubCount(id, 838);
    expect(depth.takeChanged()).toEqual([]);
    expect(depth.stride).toBe(838);
    depth.setSubCount(id, 839);
    expect(depth.takeChanged()).toEqual([String(i + 1)]);
    const base = (j: number) => Math.fround(Math.fround(depth.keyOf(String(j))) * depth.stride);
    expect(base(i + 1)).toBe(base(i) + 839);
    if (i < 9998) expect(base(i + 2)).toBeGreaterThanOrEqual(base(i + 1) + 32);
    expect(base(9999) + 32).toBeLessThanOrEqual(DEPTH_INDICES);
    depth.setSubCount(id, 838);
    expect(depth.takeChanged()).toEqual([]);
    depth.setSubCount(id, 839);
    expect(depth.takeChanged()).toEqual([]);
    depth.setSubCount(id, 838);
    depth.setDenseKeysRequired(true);
    expect(depth.keyOf(String(i + 1))).toBe(i + 1);
    expect(depth.stride).toBe(838);
  });

  it("resizes one root without scanning all wide owners or rebuilding the order", () => {
    const depth = new SceneDepth();
    for (let i = 0; i < 10000; i++) {
      depth.set(String(i), 0, 0);
      depth.setSubCount(String(i), 33);
    }
    depth.setSubCount("5000", 2048);
    depth.takeChanged();
    const choose = jest.spyOn(depth as unknown as { chooseStride(): number | undefined }, "chooseStride");
    for (const count of [2049, 2048, 2050]) {
      depth.setSubCount("5000", count);
      expect(depth.takeChanged()).toEqual([]);
    }
    depth.setSubCount("5000", 4000);
    expect(depth.takeChanged()).toEqual(["5001", "5002"]);
    expect(depth.keyOf("5001") - depth.keyOf("5000")).toBe(4000);
    expect(depth.keyOf("5002") - depth.keyOf("5001")).toBe(33);
    expect(choose).not.toHaveBeenCalled();
    depth.setSubCount("5000", 4200);
    depth.setSubCount("5001", 1300);
    depth.renumber();
    expect(choose).toHaveBeenCalledTimes(1);
    expect(depth.keyOf("5002") - depth.keyOf("5001")).toBeGreaterThanOrEqual(1300);
  });

  it("rechecks the next band before committing a local growth", () => {
    const depth = new SceneDepth();
    depth.set("a", 0, 0);
    depth.set("b", 0, 0);
    depth.set("c", 1, 0);
    depth.setSubCount("a", 2 ** 22);
    depth.takeChanged();
    const before = depth.keyOf("c");
    depth.setSubCount("a", DEPTH_INDICES - 64);
    expect(depth.keyOf("c")).toBeGreaterThan(before);
    expect(depth.keyOf("c")).toBe(DEPTH_INDICES - 32);
    expect(depth.keyOf("b")).toBe(DEPTH_INDICES - 64);
    depth.setSubCount("a", DEPTH_INDICES - 63);
    expect(() => depth.renumber()).toThrow(RangeError);
    depth.setSubCount("a", 2 ** 22);
    expectOrdered(depth, ["a", "b", "c"]);
  });

  it("keeps other large roots separate when rounding the previous multiplier down", () => {
    const depth = new SceneDepth();
    for (let i = 0; i < 10000; i++) depth.set(String(i), 0, i);
    depth.setSubCount("0", 700);
    depth.setSubCount("9000", 800);
    depth.takeChanged();
    expect(depth.stride).toBe(838);
    depth.setSubCount("0", 839);
    depth.renumber();
    for (const [i, count] of [
      [0, 839],
      [9000, 800],
    ]) {
      expect((depth.keyOf(String(i + 1)) - depth.keyOf(String(i))) * depth.stride).toBeGreaterThanOrEqual(count);
    }
  });

  it("leaves room for the suffix when the last range grows to fill the budget", () => {
    const depth = new SceneDepth();
    for (const id of ["a", "b", "c"]) depth.set(id, 0, 0);
    depth.setSubCount("c", 2 ** 22);
    depth.takeChanged();
    depth.setSubCount("c", DEPTH_INDICES - 64);
    expect(["a", "b", "c"].map((id) => depth.keyOf(id) * depth.stride)).toEqual([0, 32, 64]);
  });

  it("packs exceptional owners up to the exact budget and restores ranks on shader opt-in", () => {
    const depth = new SceneDepth();
    for (const id of ["a", "b", "c"]) depth.set(id, 1, 0);
    depth.setSubCount("b", DEPTH_INDICES - 64);
    expect(depth.keyOf("c")).toBe(DEPTH_INDICES - 32);
    expect(depth.stride).toBe(1);
    depth.set("a", 2, 0);
    expect(depth.keyOf("b")).toBe(0);
    expect(depth.keyOf("c")).toBe(DEPTH_INDICES - 64);
    depth.setSubCount("b", DEPTH_INDICES - 63);
    expect(() => depth.takeChanged()).toThrow(/b has 8388545 primitives/);
    depth.setSubCount("b", 513);
    expectOrdered(depth, ["b", "c", "a"]);
    depth.setDenseKeysRequired(true);
    expect(depth.keyOf("a")).toBe(2);
    expect(depth.stride).toBe(1024);
    depth.setSubCount("b", DEPTH_INDICES - 64);
    expect(() => depth.takeChanged()).toThrow(/uniform depth stride/);
    depth.delete("b");
    expect([depth.keyOf("c"), depth.keyOf("a")]).toEqual([0, 1]);
  });

  it("reuses dense ranks across effect toggles and releases them before a resize", () => {
    const depth = new SceneDepth();
    for (let i = 0; i < 10000; i++) depth.set(String(i), 0, i);
    depth.setSubCount("0", 513);
    depth.setDenseKeysRequired(true);
    depth.takeChanged();
    depth.setDenseKeysRequired(false);
    expect(depth.takeChanged()).toEqual([]);
    expect(depth.setDenseKeysRequired(true)).toBe(false);
    depth.setSubCount("0", 839);
    expect(() => depth.renumber()).toThrow(/uniform depth stride/);
    depth.setDenseKeysRequired(false);
    expect(depth.takeChanged()).toEqual(["1"]);
    depth.setSubCount("0", 513);
    expect(depth.setDenseKeysRequired(true)).toBe(true);
    expect(depth.keyOf("1")).toBe(1);
    expect(depth.stride).toBe(838);
  });

  it("restores exact shader-visible ranks on late opt-in and keeps them through moves, delete and resize", () => {
    const depth = new SceneDepth();
    depth.set("bottom", 100, 1);
    depth.set("middle", 200, 1);
    depth.set("top", 200, 2);
    depth.takeChanged();
    const initial = ["bottom", "middle", "top"];
    const before = initial.map((id) => depth.keyOf(id));
    expect(before).not.toEqual([0, 1, 2]);
    expect(depth.setDenseKeysRequired(true)).toBe(true);
    expect(depth.setDenseKeysRequired(true)).toBe(false);
    expect(new Set(depth.takeChanged())).toEqual(new Set(initial.filter((_, rank) => before[rank] !== rank)));
    expect(initial.map((id) => depth.keyOf(id))).toEqual([0, 1, 2]);
    depth.set("bottom", 201, 1);
    expect(["middle", "top", "bottom"].map((id) => depth.keyOf(id))).toEqual([0, 1, 2]);
    depth.delete("middle");
    depth.setSubCount("top", 129);
    expect(["top", "bottom"].map((id) => depth.keyOf(id))).toEqual([0, 1]);
    expect(depth.subBits).toBe(8);
    depth.set("new", 0, 3);
    expect(["new", "top", "bottom"].map((id) => depth.keyOf(id))).toEqual([0, 1, 2]);
  });

  it("reclaims gaps when a width increase leaves exactly one key per owner", () => {
    const depth = new SceneDepth();
    const ids = Array.from({ length: 64 }, (_, i) => `e${i}`);
    ids.forEach((id, i) => depth.set(id, 100, i));
    depth.takeChanged();
    const previous = ids.map((id) => depth.keyOf(id));
    depth.setSubCount("e0", 65537);
    expect(depth.subBits).toBe(5);
    const changed = depth.takeChanged();
    expect(depth.subBits).toBe(17);
    expect(new Set(changed)).toEqual(new Set(ids.filter((id, i) => depth.keyOf(id) !== previous[i])));
    expect(ids.map((id) => depth.keyOf(id))).toEqual(ids.map((_, i) => i));
    depth.set("e0", 101, 0);
    expectOrdered(depth, [...ids.slice(1), "e0"]);
    expect(depth.keyOf("e0")).toBe(63);
  });

  it("matches the stable order of a reference sort after batched inserts, deletes and moves", () => {
    const depth = new SceneDepth();
    const roots = new Map<string, { band: number; order: number; serial: number }>();
    let state = 0x4adb5;
    function random(limit: number): number {
      state = (state * 1664525 + 1013904223) % 2 ** 32;
      return Math.floor((state / 2 ** 32) * limit);
    }
    let serial = 0;
    for (let frame = 0; frame < 250; frame++) {
      for (let i = 0; i < 10; i++) {
        const id = `e${random(150)}`;
        if (random(4) === 0) {
          roots.delete(id);
          depth.delete(id);
        } else {
          const band = random(7) / 2 - 2;
          const order = random(9);
          roots.set(id, { band, order, serial: serial++ });
          depth.set(id, band, order);
        }
      }
      const ids = [...roots].sort(([, a], [, b]) => a.band - b.band || a.order - b.order || a.serial - b.serial);
      expectOrdered(
        depth,
        ids.map(([id]) => id)
      );
    }
  });

  it("sizes the width by the widest root", () => {
    expect([1, 32, 33, 64, 65, 100, 128, 129].map(subBitsFor)).toEqual([5, 5, 6, 6, 7, 7, 7, 8]);
  });
});

describe("depthOf", () => {
  it("is strictly increasing in key and sub and stays below 1", () => {
    expect(depthOf(0, 1)).toBeGreaterThan(depthOf(0, 0));
    expect(depthOf(1, 0)).toBeGreaterThan(depthOf(0, 31));
    expect(depthOf(2 ** 18 - 1, 31)).toBeLessThan(1);
  });

  it("takes the sub-order width: 2^subBits subs per key", () => {
    expect(depthOf(1, 0, 7)).toBeGreaterThan(depthOf(0, 127, 7));
    expect(depthOf(1, 0, 7)).toBe(depthOf(0, 128, 7));
    expect(depthOf(2 ** 16 - 1, 127, 7)).toBeLessThan(1);
  });
});
