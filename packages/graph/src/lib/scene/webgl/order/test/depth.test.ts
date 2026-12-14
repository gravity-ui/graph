import { SCENE_DEPTH, SceneDepth, depthOf, maxSubBitsFor, subBitsFor } from "../depth";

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

  it("throws, naming the widest root, once the owners times the width exceed the depth index space", () => {
    const depth = new SceneDepth();
    // 2^16 + 1 primitives need 17 bits: 64 keys x 2^17 fill the 2^23 depth indices.
    depth.set("big", 200, 0);
    depth.setSubCount("big", 2 ** 16 + 1);
    for (let i = 0; i < 63; i++) depth.set(`k${i}`, 200, i + 1);
    expect(depth.maxSub).toBe(2 ** 17 - 1);
    expect(() => depth.takeChanged()).not.toThrow();
    expect(depth.subBits).toBe(17);
    depth.set("k63", 200, 100);
    expect(depth.maxSub).toBe(2 ** 16 - 1);
    expect(() => depth.takeChanged()).toThrow(RangeError);
    expect(() => depth.keyOf("k63")).toThrow(/big has 65537 primitives/);
    depth.delete("k63");
    // maxSub follows the owner count down again, and a release counts as one owner fewer.
    expect(depth.maxSub).toBe(2 ** 17 - 1);
    expect(() => depth.takeChanged()).not.toThrow();
    depth.set("k63", 200, 100);
    expect(depth.maxSub).toBe(2 ** 16 - 1);
    depth.release("k63");
    expect(depth.maxSub).toBe(2 ** 17 - 1);
  });

  it("enforces the shared depth capacity with more than 16384 owners in one band", () => {
    const depth = new SceneDepth();
    // 129 primitives need 256 sub-orders: 32768 owners fill the 2^23 depth indices.
    for (let i = 0; i < 32768; i++) depth.set(`e${i}`, 100, i);
    depth.setSubCount("e0", 129);
    expect(depth.takeChanged()).toHaveLength(32768);
    expect(depth.subBits).toBe(8);
    expect(depth.keyOf("e32767")).toBe(32767);
    depth.set("overflow", 100, 32768);
    expect(() => depth.takeChanged()).toThrow(/32769 owner elements.*e0 has 129 primitives/);
    depth.delete("overflow");
    expect(() => depth.takeChanged()).not.toThrow();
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
    expect(depth.preserveDenseKeys()).toBe(true);
    expect(depth.preserveDenseKeys()).toBe(false);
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

  it("sizes the width by the widest root and the room by the number of keys", () => {
    expect([1, 32, 33, 64, 65, 100, 128, 129].map(subBitsFor)).toEqual([5, 5, 6, 6, 7, 7, 7, 8]);
    expect(maxSubBitsFor(0)).toBe(SCENE_DEPTH.INDEX_BITS);
    expect(maxSubBitsFor(1)).toBe(23);
    expect(maxSubBitsFor(2 ** 18)).toBe(5);
    expect(maxSubBitsFor(2 ** 18 + 1)).toBe(4);
    expect(maxSubBitsFor(1000)).toBe(13);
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
