import {
  DIM_TEXEL,
  ElementTable,
  HIDDEN_ALPHA,
  PART_SLOTS,
  STYLE_ROW_TEXELS,
  StyleTable,
  TABLE_WIDTH,
} from "../tables";

describe("ElementTable", () => {
  it("writes one texel per element and reports dirty rows", () => {
    const table = new ElementTable();
    table.write("a", 10, 20, 7, false, 2);
    const i = table.indexOf("a");
    expect([...table.data.subarray(i * 4, i * 4 + 4)]).toEqual([10, 20, 7, 2]);
    expect(table.takeDirtyRows()).toEqual([0, 1]);
    expect(table.takeDirtyRows()).toBeNull();
  });

  it("marks hidden elements with key -1 and reuses freed slots", () => {
    const table = new ElementTable();
    table.write("a", 0, 0, 3, true, 0);
    expect(table.data[table.indexOf("a") * 4 + 2]).toBe(-1);
    const slot = table.indexOf("a");
    table.free("a");
    expect(table.indexOf("b")).toBe(slot);
  });

  it("changes the origin revision only for stored coordinate changes, including slot reuse", () => {
    const table = new ElementTable();
    const empty = table.originRevision;
    table.write("a", 1, 2, 3, false, 0);
    const moved = table.originRevision;
    expect(moved).not.toBe(empty);
    table.takeDirtyRows();

    table.write("a", 1 + 2 ** -25, 2, 4, true, 5);
    expect(table.originRevision).toBe(moved);
    expect(table.takeDirtyRows()).toEqual([0, 1]);

    table.free("a");
    const freed = table.originRevision;
    expect(freed).not.toBe(moved);
    expect(table.indexOf("b")).toBe(0);
    expect(table.originRevision).toBe(freed);
    table.write("b", 0, 3, 4, false, 0);
    expect(table.originRevision).not.toBe(freed);
    expect(new ElementTable().originRevision).not.toBe(table.originRevision);
  });

  it("invalidates cached depths when hiding, reordering or reusing a slot", () => {
    const table = new ElementTable();
    table.write("a", 0, 0, 1, false, 0);
    const initial = table.depthRevision;
    table.write("a", 2, 3, 1, false, 5);
    expect(table.depthRevision).toBe(initial);
    table.write("a", 2, 3, 2, false, 5);
    const reordered = table.depthRevision;
    expect(reordered).not.toBe(initial);
    table.write("a", 2, 3, 2, true, 5);
    const hidden = table.depthRevision;
    expect(hidden).not.toBe(reordered);
    table.free("a");
    table.write("b", 2, 3, 2, false, 5);
    expect(table.depthRevision).not.toBe(hidden);
    expect(new ElementTable().depthRevision).not.toBe(table.depthRevision);
  });

  it("reserves backing rows without adding logical or dirty rows", () => {
    const table = new ElementTable();
    for (let i = 0; i <= 2 * TABLE_WIDTH; i++) table.write(`e${i}`, i, -i, 3, false, 2);
    const reserved = table.data;
    const floatsPerRow = TABLE_WIDTH * 4;
    expect(table.rows).toBe(3);
    expect(reserved.length).toBeGreaterThan(3 * floatsPerRow);
    expect(table.takeDirtyRows()).toEqual([0, 3]);
    expect(table.takeDirtyRows()).toBeNull();
    expect(table.indexOf("e1")).toBe(1);
    expect([...reserved.subarray(4, 8)]).toEqual([1, -1, 3, 2]);

    for (let i = 2 * TABLE_WIDTH + 1; i <= 3 * TABLE_WIDTH; i++) table.indexOf(`e${i}`);
    table.write(`e${3 * TABLE_WIDTH}`, 10, 20, 7, false, 2);
    expect(table.data).toBe(reserved);
    expect(table.rows).toBe(4);
    expect(table.takeDirtyRows()).toEqual([3, 4]);
    expect([...reserved.subarray(3 * floatsPerRow, 3 * floatsPerRow + 4)]).toEqual([10, 20, 7, 2]);
  });
});

describe("StyleTable", () => {
  it("writes colour overrides per part slot", () => {
    const table = new StyleTable();
    const border = table.slotOf("border");
    table.setStyles([{}, { parts: { border: { color: "#ff0000" } } }, { parts: { title: { visible: false } } }]);
    const texel = (row: number, slot: number): number[] => [
      ...table.data.subarray((row * STYLE_ROW_TEXELS + slot) * 4, (row * STYLE_ROW_TEXELS + slot) * 4 + 4),
    ];
    expect(texel(0, border)).toEqual([0, 0, 0, -1]);
    expect(texel(1, border)).toEqual([1, 0, 0, 1]);
    expect(texel(2, table.slotOf("title"))[3]).toBe(-2);
    expect(table.takeDirtyRows()).toEqual([0, 3]);
  });

  it("only dirties replaced rows and clears old paints", () => {
    const table = new StyleTable();
    const stable = {};
    table.setStyles([stable, { parts: { body: { color: "#f00" } } }, stable]);
    expect(table.takeDirtyRows()).toEqual([0, 3]);
    table.setStyles([stable, stable, stable]);
    expect(table.takeDirtyRows()).toEqual([1, 2]);
    expect(table.data[(STYLE_ROW_TEXELS + 1) * 4 + 3]).toBe(-1);
    table.setStyles([stable, stable, stable]);
    expect(table.takeDirtyRows()).toBeNull();
  });

  it("keeps slot 0 for primitives without a part", () => {
    expect(new StyleTable().slotOf(undefined)).toBe(0);
  });

  it("writes base colours after the override texels of a row", () => {
    const table = new StyleTable();
    const slot = table.slotOf("body");
    table.setStyles([{}, { base: { body: { color: "#ff0000" } }, parts: { body: { color: "#0000ff" } } }]);
    const row = 1;
    const override = (row * STYLE_ROW_TEXELS + slot) * 4;
    const base = (row * STYLE_ROW_TEXELS + PART_SLOTS + slot) * 4;
    expect(Array.from(table.data.slice(override, override + 4))).toEqual([0, 0, 1, 1]);
    expect(Array.from(table.data.slice(base, base + 4))).toEqual([1, 0, 0, 1]);
  });

  it("leaves translucent colours out of the table: the encoder bakes them", () => {
    const table = new StyleTable();
    const slot = table.slotOf("border");
    table.setStyles([{}, { parts: { border: { color: "rgba(255, 0, 0, 0.5)" } } }]);
    const row = 1;
    const at = (row * STYLE_ROW_TEXELS + slot) * 4;
    expect(table.data[at + 3]).toBe(-1);
  });

  it("hides a part by base visible: false unless the override shows it", () => {
    const table = new StyleTable();
    const slot = table.slotOf("title");
    table.setStyles([
      {},
      { base: { title: { visible: false } } },
      { base: { title: { visible: false } }, parts: { title: { visible: true } } },
      { base: { title: { visible: false, color: "#ff0000" } }, parts: { title: { color: "#0000ff" } } },
      { base: { title: { visible: true } }, parts: { title: { visible: false } } },
    ]);
    const alpha = (row: number): number => table.data[(row * STYLE_ROW_TEXELS + slot) * 4 + 3];
    expect(alpha(1)).toBe(HIDDEN_ALPHA);
    expect(alpha(2)).toBe(-1);
    expect(alpha(3)).toBe(HIDDEN_ALPHA);
    expect(alpha(4)).toBe(HIDDEN_ALPHA);
    const mask = 2 ** slot;
    expect(Array.from(table.hiddenParts)).toEqual([0, mask, 0, mask, mask]);
    const base = (3 * STYLE_ROW_TEXELS + PART_SLOTS + slot) * 4;
    expect(Array.from(table.data.slice(base, base + 4))).toEqual([1, 0, 0, 1]);
  });

  it("reserves the overlap of switchable parts while every state still uses its own visibility", () => {
    const table = new StyleTable();
    const base = { glow: { visible: false }, halo: { visible: false } };
    const resting = { base };
    const running = { base, parts: { glow: { visible: true } } };
    const otherBase = { base: { glow: { visible: false } } };
    table.setStyles([{}, resting, running, otherBase]);
    expect(table.hiddenParts[1]).not.toBe(table.hiddenParts[2]);
    expect(table.orderHiddenParts[1]).toBe(table.orderHiddenParts[2]);
    expect(table.hiddenForOrder(1, "glow")).toBe(false);
    expect(table.hiddenForOrder(1, "halo")).toBe(true);
    expect(table.hiddenForOrder(3, "glow")).toBe(true);

    table.setStyles([{}, resting, {}, otherBase]);
    expect(table.hiddenForOrder(1, "glow")).toBe(true);
    expect(table.hiddenForOrder(1, "halo")).toBe(true);
    expect(table.hiddenForOrder(1, "unregistered")).toBe(false);
  });

  it("leaves a translucent base colour out of the table and keeps visible: false in the override texel", () => {
    const table = new StyleTable();
    const slot = table.slotOf("body");
    table.setStyles([
      {},
      { base: { body: { color: "#ff000080" } }, parts: { body: { color: "#00ff0080", visible: false } } },
    ]);
    const override = (STYLE_ROW_TEXELS + slot) * 4;
    const base = (STYLE_ROW_TEXELS + PART_SLOTS + slot) * 4;
    expect(table.data[base + 3]).toBe(-1);
    expect(table.data[override + 3]).toBe(-2);
  });

  it("leaves the override colour of a faded part out of the table: the encoder bakes it, faded", () => {
    const table = new StyleTable();
    const body = table.slotOf("body");
    const border = table.slotOf("border");
    table.setStyles([
      {},
      { opacity: 0.5, parts: { body: { color: "#ff0000" }, border: { color: "#00ff00", visible: false } } },
      { parts: { body: { color: "#ff0000", opacity: 0.5 }, border: { color: "#00ff00", opacity: 1 } } },
      { opacity: 1, parts: { body: { color: "#ff0000" } } },
    ]);
    const override = (row: number, slot: number): number[] => {
      const at = (row * STYLE_ROW_TEXELS + slot) * 4;
      return Array.from(table.data.slice(at, at + 4));
    };
    // The element's opacity fades every part: no colour, but visible: false still hides.
    expect(override(1, body)[3]).toBe(-1);
    expect(override(1, border)[3]).toBe(HIDDEN_ALPHA);
    // A part's own opacity fades only that part.
    expect(override(2, body)[3]).toBe(-1);
    expect(override(2, border)).toEqual([0, 1, 0, 1]);
    // Opacity 1 changes nothing.
    expect(override(3, body)).toEqual([1, 0, 0, 1]);
  });

  it("writes the effective dim of every part slot after the base texels; slot 0 holds the element dim", () => {
    expect(STYLE_ROW_TEXELS).toBe(3 * PART_SLOTS);
    expect(DIM_TEXEL).toBe(2 * PART_SLOTS);
    const table = new StyleTable();
    const body = table.slotOf("body");
    const border = table.slotOf("border");
    table.setStyles([
      {},
      { dim: 0.4, parts: { border: { dim: 0.1 } } },
      { dim: 0.4, base: { body: { dim: 0.2 } }, parts: { body: { dim: 0.7 } } },
      { base: { body: { dim: 3 } }, parts: { border: { color: "#ff0000" } } },
    ]);
    const dim = (row: number, slot: number): number[] => {
      const at = (row * STYLE_ROW_TEXELS + DIM_TEXEL + slot) * 4;
      return Array.from(table.data.slice(at, at + 4));
    };
    // No dim: zero in every slot.
    for (let slot = 0; slot < PART_SLOTS; slot++) expect(dim(0, slot)).toEqual([0, 0, 0, 0]);
    // The element dim on slot 0, on a part the row does not name and on a slot registered later; the part's own dim.
    expect(dim(1, 0)[0]).toBeCloseTo(0.4);
    expect(dim(1, body)[0]).toBeCloseTo(0.4);
    expect(dim(1, border)[0]).toBeCloseTo(0.1);
    expect(dim(1, PART_SLOTS - 1)[0]).toBeCloseTo(0.4);
    // The override's dim wins over the base's.
    expect(dim(2, body)[0]).toBeCloseTo(0.7);
    expect(dim(2, 0)[0]).toBeCloseTo(0.4);
    // Clamped to [0, 1]; a part without a dim of its own and no element dim has none.
    expect(dim(3, body)[0]).toBe(1);
    expect(dim(3, border)[0]).toBe(0);
    expect(dim(3, 0)[0]).toBe(0);
  });

  it("rejects the reserved part name none", () => {
    expect(() => new StyleTable().slotOf("none")).toThrow(/reserved/);
  });

  it("has 15 part slots after none", () => {
    const table = new StyleTable();
    for (let i = 1; i <= 15; i++) expect(table.slotOf(`part${i}`)).toBe(i);
    expect(table.slotOf("part16")).toBe(0);
    const parts = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`local${i}`, {}]));
    table.setStyles([{ parts }]);
    expect(() => table.setStyles([{ parts, base: { extra: {} } }])).toThrow(/at most 15 distinct parts/);
    expect(STYLE_ROW_TEXELS).toBe(48);
  });

  it("reuses one row across unrelated schemas and never aliases an unstyled part", () => {
    const table = new StyleTable();
    for (let i = 0; i < 100; i++) {
      const part = `name${i}`;
      const style = { parts: { [part]: { color: "#ff0000" } } };
      table.setStyles([style]);
      const slot = table.slotsByRow[0];
      expect(slot(part)).toBeGreaterThan(0);
      expect(slot("name0") === slot(part)).toBe(i === 0);
      expect(table.data[slot(part) * 4]).toBe(1);
      expect(table.data.byteLength).toBe(768);
    }
  });

  it("keeps local slots across replacement and resets absent rules to the row defaults", () => {
    const table = new StyleTable();
    for (let i = 0; i < 15; i++) table.slotOf(`p${i}`);
    const first = { base: { z: { color: "#ff0000", visible: false, dim: 0.9 } } };
    table.setStyles([first]);
    const original = table.slotsByRow[0];
    const z = original("z");
    const replacement = { dim: 0.25, parts: { p14: { color: "#00ff00" } } };
    // A pending element update must use the same schema the texture will publish.
    const pending = table.slotsFor(0, replacement);
    expect(table.slotsByRow[0]).toBe(original);
    expect(pending("z")).toBe(z);
    expect(pending("p14")).not.toBe(z);
    expect(original("p14")).toBe(0);
    table.setStyles([replacement]);
    expect(table.slotsByRow[0]).toBe(pending);
    expect(table.data[z * 4 + 3]).toBe(-1);
    expect(table.data[(PART_SLOTS + z) * 4 + 3]).toBe(-1);
    expect(table.data[(DIM_TEXEL + z) * 4]).toBe(0.25);
    expect(table.hiddenForOrder(0, "z")).toBe(false);
    table.setStyles([first]);
    expect(table.slotsByRow[0]).toBe(pending);
    expect(table.hiddenForOrder(0, "z")).toBe(true);
    expect(table.data[(PART_SLOTS + z) * 4]).toBe(1);
  });

  it("keeps independent histories when two rows switch to the same style object", () => {
    const table = new StyleTable();
    for (let i = 0; i < 15; i++) table.slotOf(`p${i}`);
    const shared = { parts: { z: { visible: false } } };
    table.setStyles([{ parts: { z: {} } }, { base: { a: {}, z: {} } }]);
    const previous = table.slotsByRow;
    table.setStyles([shared, shared]);
    expect(table.slotsByRow).toEqual(previous);
    expect(table.slotsByRow[0]("z")).toBe(1);
    expect(table.slotsByRow[1]("z")).toBe(2);
    expect(Array.from(table.hiddenParts)).toEqual([2, 4]);
    expect(table.hiddenForOrder(1, "a")).toBe(false);
    table.setStyles([shared]);
    table.setStyles([shared, shared]);
    expect(table.slotsByRow[1]("z")).toBe(1);
  });

  it("preserves existing parts when a shared row first needs local slots", () => {
    const table = new StyleTable();
    table.setStyles([{ parts: { z: {} } }]);
    const original = table.slotsByRow[0]("z");
    for (let i = 0; i < 14; i++) table.slotOf(`p${i}`);
    table.setStyles([{ parts: { a: {}, z: {} } }]);
    expect(table.slotsByRow[0]("z")).toBe(original);
    expect(table.slotsByRow[0]("a")).toBe(2);
  });

  it("compacts a full local history without mutating the old mapping", () => {
    const table = new StyleTable();
    for (let i = 0; i < 15; i++) table.slotOf(`p${i}`);
    for (let i = 0; i < 15; i++) table.setStyles([{ parts: { [`local${i}`]: {} } }]);
    const full = table.slotsByRow[0];
    expect(full("local14")).toBe(15);
    table.setStyles([{ parts: { extra: {}, local14: {} } }]);
    const compact = table.slotsByRow[0];
    expect(compact("local0")).toBe(0);
    expect(compact("local14")).toBe(15);
    table.setStyles([{ parts: { extra: {}, local14: {}, next: {} } }]);
    expect(table.slotsByRow[0]("next")).toBe(2);
    expect(table.slotsByRow[0]("local14")).toBe(15);
    expect(compact("extra")).toBe(1);
    expect(full("extra")).toBe(0);
    expect(full("local14")).toBe(15);
    expect(() => table.setStyles([{ parts: { none: {} } }])).toThrow(/reserved/);
  });

  it("intersects hidden names across states even when the same name changes slot", () => {
    const table = new StyleTable();
    const base = { glow: { visible: false }, z: { visible: false } };
    const resting = { base };
    const running = { base, parts: { a: {}, glow: { visible: true } } };
    const other = { base: { b: { visible: false }, y: { visible: false } } };
    table.setStyles([...Array.from({ length: 15 }, (_, i) => ({ parts: { [`p${i}`]: {} } })), resting, running, other]);
    expect(table.slotsByRow[15]("z")).not.toBe(table.slotsByRow[16]("z"));
    for (const row of [15, 16]) {
      expect(table.hiddenForOrder(row, "glow")).toBe(false);
      expect(table.hiddenForOrder(row, "z")).toBe(true);
    }
    expect(table.hiddenForOrder(17, "b")).toBe(true);
  });
});
