import { styleDim, styleOpacity } from "../../styles/style";
import type { TScenePartStyle, TSceneStyle } from "../../types";
import { colorFloats, parseColorAlpha } from "../../utils/colorAlpha";

export const TABLE_WIDTH = 1024;
export const PART_SLOTS = 16;
/** The first dim texel of a style row: texels `DIM_TEXEL + slot` hold the dim of each part slot in r. */
export const DIM_TEXEL = 2 * PART_SLOTS;
/** Texels of a style row: the override of every part slot, then its base colour, then its dim. */
export const STYLE_ROW_TEXELS = 3 * PART_SLOTS;

/** The alpha of a texel without a colour: an override that keeps the paint, a base that paints nothing. */
const NO_COLOR_ALPHA = -1;
/** The alpha of a slot whose part is hidden by `visible: false`: below it the shader culls the primitive. */
export const HIDDEN_ALPHA = -2;
/** The instance alpha of a paint that the primitive leaves unset: the shader takes the base colour of its part. */
export const USE_BASE_ALPHA = -3;

let lastOriginRevision = 0;
let lastDepthRevision = 0;

/** One texel per element: (originX, originY, elementKey or -1 when hidden, styleId). */
export class ElementTable {
  public data = new Float32Array(TABLE_WIDTH * 4);

  private slots = new Map<string, number>();
  private freeSlots: number[] = [];
  private used = 0;
  private dirtyMin = Infinity;
  private dirtyMax = -1;
  private originChanges = ++lastOriginRevision;
  private depthChanges = ++lastDepthRevision;

  public get rows(): number {
    return Math.ceil(this.used / TABLE_WIDTH);
  }

  /** Changes with the stored origins or when the table is replaced. */
  public get originRevision(): number {
    return this.originChanges;
  }

  /** Includes the hidden sentinel and slot reuse. */
  public get depthRevision(): number {
    return this.depthChanges;
  }

  public indexOf(id: string): number {
    const known = this.slots.get(id);
    if (known !== undefined) return known;
    const index = this.freeSlots.pop() ?? this.used++;
    this.slots.set(id, index);
    this.ensureCapacity(index);
    return index;
  }

  public write(id: string, x: number, y: number, key: number, hidden: boolean, styleId: number): void {
    const index = this.indexOf(id);
    this.put(index, x, y, hidden ? -1 : key, styleId);
  }

  /** Last written style row, even if the store element has already been mutated. */
  public styleOf(id: string): number {
    const index = this.slots.get(id);
    return index === undefined ? 0 : this.data[index * 4 + 3];
  }

  public free(id: string): void {
    const index = this.slots.get(id);
    if (index === undefined) return;
    this.slots.delete(id);
    this.put(index, 0, 0, -1, 0);
    this.freeSlots.push(index);
  }

  /** The rows [from, to) changed since the last call, or null. */
  public takeDirtyRows(): [number, number] | null {
    if (this.dirtyMax < 0) return null;
    const range: [number, number] = [this.dirtyMin, this.dirtyMax + 1];
    this.dirtyMin = Infinity;
    this.dirtyMax = -1;
    return range;
  }

  private put(index: number, x: number, y: number, key: number, styleId: number): void {
    const at = index * 4;
    x = Math.fround(x);
    y = Math.fround(y);
    if (!Object.is(this.data[at], x) || !Object.is(this.data[at + 1], y)) {
      this.originChanges = ++lastOriginRevision;
    }
    this.data[at] = x;
    this.data[at + 1] = y;
    if (this.data[at + 2] !== key) this.depthChanges = ++lastDepthRevision;
    this.data[at + 2] = key;
    this.data[at + 3] = styleId;
    const row = Math.floor(index / TABLE_WIDTH);
    this.dirtyMin = Math.min(this.dirtyMin, row);
    this.dirtyMax = Math.max(this.dirtyMax, row);
  }

  private ensureCapacity(index: number): void {
    const needed = (Math.floor(index / TABLE_WIDTH) + 1) * TABLE_WIDTH * 4;
    if (needed <= this.data.length) return;
    // Reserve CPU space geometrically. The texture still uses the logical row count.
    const grown = new Float32Array(Math.max(needed, this.data.length * 2));
    grown.set(this.data);
    this.data = grown;
  }
}

/** Writes an opaque colour at `at`; a translucent one is baked into the primitive by the encoder instead. */
function writeOpaque(data: Float32Array, at: number, paint: Readonly<TScenePartStyle>): void {
  if (paint.color !== undefined && parseColorAlpha(paint.color) >= 1) data.set(colorFloats(paint.color), at);
}

type TSlots = (part: string | undefined) => number;
type TRowSchema = {
  style: TSceneStyle;
  resolve: TSlots;
  local?: ReadonlyMap<string, number>;
};

function localSlots(slots: ReadonlyMap<string, number>): TSlots {
  return (part) => {
    checkPart(part);
    return part === undefined ? 0 : slots.get(part) ?? 0;
  };
}

function checkPart(part: string | undefined): void {
  if (part === "none") throw new Error('The part name "none" is reserved for primitives without a part');
}

/**
 * One row per style id, `STYLE_ROW_TEXELS` texels (r, g, b, a) per row:
 * - texels 0..15 override the paint of a part slot (a = -1: no override, -2: the part is hidden);
 * - texels 16..31 are the base colour that fills an unset paint of the slot (a = -1: none, the paint draws nothing);
 * - texels 32..47 hold the effective dim of the slot in r (`styleDim`): slot 0 ("none") and every part the row does
 *   not name hold the element's `dim`, so a slot registered after the row was written reads the right value.
 *
 * A part is hidden by its effective visibility: the override's `visible`, else the base's. Translucent colours are not
 * in the table: `bakeElementStyle` puts them into the primitive, which then lands in the translucent pass. Neither is
 * the override colour of a part whose effective opacity (`styleOpacity`) is below 1: the encoder bakes it, faded.
 */
export class StyleTable {
  public data = new Float32Array(0);
  public hiddenParts = new Uint16Array(0);
  /** Parts hidden in every registered state with the same base visibility. */
  public orderHiddenParts = new Uint16Array(0);

  private slots = new Map<string, number>([["none", 0]]);
  // applyMany may encode against a replacement before setStyles publishes its texture row.
  private readonly schemas: TRowSchema[] = [];
  private rowsOfSlots: TSlots[] = [];
  private dirtyMin = Infinity;
  private dirtyMax = -1;
  private previous: readonly TSceneStyle[] = [];
  private readonly hidden: Set<string>[] = [];
  private readonly baseKeys: string[] = [];

  public get rows(): number {
    return this.rowsOfSlots.length;
  }

  /** Published slot assignments, replaced as a unit with the texture data. */
  public get slotsByRow(): readonly TSlots[] {
    return this.rowsOfSlots;
  }

  /** A bounded preference, never a budget. Keep common state switches instance-free even for late rules. */
  public readonly slotOf: TSlots = (part) => {
    checkPart(part);
    if (part === undefined) return 0;
    const known = this.slots.get(part);
    if (known !== undefined) return known;
    if (this.slots.size >= PART_SLOTS) return 0;
    const slot = this.slots.size;
    this.slots.set(part, slot);
    return slot;
  };

  /** The same style object may be used by rows with different resident instances. */
  public slotsFor(row: number, style: TSceneStyle | undefined): TSlots {
    if (!style) return this.slotOf;
    const previous = this.schemas[row];
    if (previous?.style === style) return previous.resolve;
    const schema = this.schemaFor(style, previous);
    this.schemas[row] = schema;
    return schema.resolve;
  }

  private schemaFor(style: TSceneStyle, previous?: TRowSchema): TRowSchema {
    const names = [...new Set([...Object.keys(style.base ?? {}), ...Object.keys(style.parts ?? {})])];
    if (names.length >= PART_SLOTS) {
      throw new Error(`A scene style supports at most ${PART_SLOTS - 1} distinct parts`);
    }
    const kept = previous?.local;
    if (!kept && names.every((name) => this.slotOf(name) !== 0)) return { style, resolve: this.slotOf };
    if (previous && kept && names.every((name) => kept.has(name))) return { ...previous, style };

    // Keep absent names while there is room. When history fills the row, release only
    // obsolete names: moving a surviving part can force every instance using it to be rewritten.
    const local = new Map(kept);
    if (!kept && previous) {
      // The first local mapping can also preserve numbers used in the shared table.
      for (const name of names) {
        const shared = this.slots.get(name);
        if (shared) local.set(name, shared);
      }
    }
    const added = names.filter((name) => !local.has(name)).sort();
    if (local.size + added.length >= PART_SLOTS) {
      for (const name of local.keys()) if (!names.includes(name)) local.delete(name);
    }
    const occupied = new Set(local.values());
    let slot = 1;
    for (const name of added) {
      checkPart(name);
      while (occupied.has(slot)) slot++;
      local.set(name, slot++);
    }
    return { style, local, resolve: localSlots(local) };
  }

  /* eslint-disable no-bitwise -- Each bit represents one of the 16 GPU part slots. */
  public setStyles(styles: readonly TSceneStyle[]): void {
    const resized = this.rows !== styles.length;
    const data = resized ? new Float32Array(styles.length * STYLE_ROW_TEXELS * 4) : this.data;
    const hidden = this.hidden;
    hidden.length = this.baseKeys.length = styles.length;
    if (resized) {
      this.dirtyMin = 0;
      this.dirtyMax = styles.length - 1;
    }
    const hiddenParts = new Uint16Array(styles.length);
    this.schemas.length = styles.length;
    const slots = styles.map((style, row) => this.slotsFor(row, style));
    const groups = new Map<string, number[]>();

    styles.forEach((style, row) => {
      const rowAt = row * STYLE_ROW_TEXELS;
      if (!resized && style === this.previous[row]) {
        hiddenParts[row] = this.hiddenParts[row];
        return;
      }
      this.dirtyMin = Math.min(row, this.dirtyMin);
      this.dirtyMax = Math.max(row, this.dirtyMax);
      hidden[row] = new Set();
      data.fill(0, rowAt * 4, (rowAt + STYLE_ROW_TEXELS) * 4);
      for (let i = rowAt * 4 + 3; i < (rowAt + DIM_TEXEL) * 4; i += 4) data[i] = NO_COLOR_ALPHA;
      const dimAt = (slot: number): number => (rowAt + DIM_TEXEL + slot) * 4;
      const elementDim = styleDim(style, undefined);
      for (let slot = 0; slot < PART_SLOTS; slot++) data[dimAt(slot)] = elementDim;
      const parts = new Set([...Object.keys(style.parts ?? {}), ...Object.keys(style.base ?? {})]);
      const baseHidden: string[] = [];
      for (const part of parts) {
        const override = style.parts?.[part];
        const base = style.base?.[part];
        const slot = slots[row](part);
        const at = (rowAt + slot) * 4;
        if (base?.visible === false) baseHidden.push(part);
        // A faded part's colours are baked with its opacity: an override here would paint over them.
        if (override && styleOpacity(style, part) >= 1) writeOpaque(data, at, override);
        if (base) writeOpaque(data, (rowAt + PART_SLOTS + slot) * 4, base);
        // An effectively invisible part hides the whole primitive that has it: the shaders cull it.
        if ((override?.visible ?? base?.visible) === false) {
          data[at + 3] = HIDDEN_ALPHA;
          hidden[row].add(part);
          hiddenParts[row] += 2 ** slot;
        }
        data[dimAt(slot)] = styleDim(style, part);
      }
      // Equal bits in unrelated rows need not mean the same part. Intersect by name, then project back.
      this.baseKeys[row] = JSON.stringify(baseHidden.sort());
    });
    this.baseKeys.forEach((key, row) => {
      const group = groups.get(key);
      if (group) group.push(row);
      else groups.set(key, [row]);
    });
    this.orderHiddenParts = new Uint16Array(styles.length);
    for (const rows of groups.values()) {
      for (const part of hidden[rows[0]]) {
        if (rows.every((row) => hidden[row].has(part))) {
          for (const row of rows) this.orderHiddenParts[row] |= 1 << slots[row](part);
        }
      }
    }
    this.rowsOfSlots = slots;
    this.data = data;
    this.hiddenParts = hiddenParts;
    this.previous = styles;
  }

  /** A state change may reveal a resident part without changing its place in the painter order. */
  public hiddenForOrder(row: number, part: string | undefined): boolean {
    const slot = this.rowsOfSlots[row]?.(part) ?? 0;
    return Boolean((this.orderHiddenParts[row] ?? 0) & (1 << slot));
  }

  /* eslint-enable no-bitwise */

  public takeDirtyRows(): [number, number] | null {
    if (this.dirtyMax < 0) return null;
    const range: [number, number] = [this.dirtyMin, this.dirtyMax + 1];
    this.dirtyMin = Infinity;
    this.dirtyMax = -1;
    return range;
  }
}
