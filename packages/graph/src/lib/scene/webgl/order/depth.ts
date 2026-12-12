// packages/graph/src/lib/scene/webgl/depth.ts
import type { TSceneChange } from "../../types";

/**
 * The depth layout. Owner elements (roots) take ordered keys over at most 2^BAND_BITS zIndex bands, sharing the depth
 * budget regardless of their band. The shader computes key * stride + sub, always below 2^23 for a 24-bit buffer.
 * subBits bounds local indices for translucent ordering, independently of the physical stride.
 */
export const SCENE_DEPTH = { BAND_BITS: 4, MIN_SUB_BITS: 5, INDEX_BITS: 23 } as const;

const MAX_BANDS = 2 ** SCENE_DEPTH.BAND_BITS;

/** Number of distinct depth indices available to all bands. */
export const DEPTH_INDICES = 2 ** SCENE_DEPTH.INDEX_BITS;

/** The sub-order width a root needs for `count` primitives, its child elements' included: at least MIN_SUB_BITS. */
export function subBitsFor(count: number): number {
  let bits: number = SCENE_DEPTH.MIN_SUB_BITS;
  while (2 ** bits < count) bits++;
  return bits;
}

/** Minimum reservation per root, including empty roots that still participate in ordering. */
export const MIN_STRIDE = 2 ** SCENE_DEPTH.MIN_SUB_BITS;

/** Depth in [0, 1): larger is nearer. Draw with depthFunc GREATER and clearDepth 0. */
export function depthOf(elementKey: number, sub: number, subBits: number = SCENE_DEPTH.MIN_SUB_BITS): number {
  return (elementKey * 2 ** subBits + sub + 1) / (DEPTH_INDICES + 1);
}

/**
 * Whether a change moves its element in the depth: an update of its zIndex (a style's raise included) or order, or an
 * update without fields (every field).
 */
export function movesInDepth(change: TSceneChange): boolean {
  const { fields } = change;
  return change.type === "update" && (!fields || fields.has("zIndex") || fields.has("order"));
}

const UNASSIGNED_KEY = -1;
type TEntry = { readonly id: string; readonly order: number; key: number };

/**
 * Ordered depth keys for roots. Rebuild dirty bands once per frame and fit moved entries between the retained
 * neighbours. A compact relayout restores space if an interval fills up or the sub-order width reduces capacity.
 * `setSubCount` includes the owner's children. Only the element table stores root keys.
 */
export class SceneDepth {
  /** Entries per zIndex, sorted by order as of the last renumber. */
  private readonly bands = new Map<number, TEntry[]>();
  /** The current entry and zIndex of every element. */
  private readonly entryOf = new Map<string, TEntry>();
  private readonly zIndexOf = new Map<string, number>();
  /** Elements per zIndex now, for the capacity checks. */
  private readonly counts = new Map<number, number>();
  /** Entries set since the last renumber, by zIndex. */
  private readonly added = new Map<number, TEntry[]>();
  private readonly dirtyBands = new Set<number>();
  /** Upper bound on any assigned key, so a change of sub-order width can reclaim the key budget. */
  private highestKey = -1;
  private denseRequired = false;
  /** Cached contiguous ranks remain valid until the next layout change, even after the last effect leaves. */
  private denseOffsets?: Map<number, number>;
  private readonly keys = new Map<string, number>();
  private readonly changed = new Set<string>();
  /** Elements whose own zIndex or order was set since `takeSet`. */
  private readonly own = new Set<string>();
  /** Counts including children for roots exceeding the minimum reservation. */
  private readonly subCounts = new Map<string, number>();
  /** Roots per needed width (`subBitsFor`), indexed by the width: the widest one sets `subBits`. */
  private readonly widths: number[] = [];
  /** A root's needed width changed since the last renumber. */
  private widthDirty = false;
  /** A single resized root can use the previous order. Null means several roots changed. */
  private resized?: string | null;
  private width: number = SCENE_DEPTH.MIN_SUB_BITS;
  private step = MIN_STRIDE;
  private variable = false;
  /** Recomputed before a full packing pass. */
  private rangeSize = 0;

  /** Bits needed for local primitive indices, including children. */
  public get subBits(): number {
    return this.width;
  }

  public get stride(): number {
    return this.step;
  }

  // Encoding precedes the final owner counts. Check the combined budget at renumber.
  public readonly maxSub = DEPTH_INDICES - 1;

  /** Records the sub-orders a root needs (its primitives with its child elements'); the next renumber sets the width. */
  public setSubCount(id: string, count: number): void {
    if (count <= MIN_STRIDE) {
      this.deleteCount(id);
      return;
    }
    const before = this.subCounts.get(id);
    if (before === count) return;
    this.markResized(id);
    if (before !== undefined) this.countWidth(subBitsFor(before), -1);
    this.subCounts.set(id, count);
    this.countWidth(subBitsFor(count), 1);
  }

  public set(id: string, zIndex: number, order: number): void {
    const previous = this.zIndexOf.get(id);
    this.assertFits(zIndex, previous);
    if (previous !== undefined) {
      this.uncount(previous);
      this.dirtyBands.add(previous);
    }
    const entry: TEntry = { id, order, key: UNASSIGNED_KEY };
    this.entryOf.set(id, entry);
    this.zIndexOf.set(id, zIndex);
    this.counts.set(zIndex, (this.counts.get(zIndex) ?? 0) + 1);
    const list = this.added.get(zIndex);
    if (list) list.push(entry);
    else this.added.set(zIndex, [entry]);
    this.dirtyBands.add(zIndex);
    this.own.add(id);
  }

  public delete(id: string): void {
    // A released element has no place but may still have a key.
    this.release(id);
    this.keys.delete(id);
    this.changed.delete(id);
    this.own.delete(id);
    this.deleteCount(id);
  }

  private markResized(id: string): void {
    if (this.resized === undefined) this.resized = id;
    else if (this.resized !== id) this.resized = null;
  }

  private deleteCount(id: string): void {
    const count = this.subCounts.get(id);
    if (count !== undefined) {
      this.markResized(id);
      this.subCounts.delete(id);
      this.countWidth(subBitsFor(count), -1);
    }
  }

  /**
   * Gives up the element's place in its band until its next `set`, keeping its key, so the key comparison of the next
   * renumber still sees whether it moved. A frame releases every element it moves, and deletes, before it sets any
   * (see `movesInDepth`): each state it passes through is then part of its start or of its end state, so it fits the
   * band limit whenever applying its changes one by one did (review C1).
   */
  public release(id: string): void {
    const zIndex = this.zIndexOf.get(id);
    if (zIndex === undefined) return;
    this.uncount(zIndex);
    this.entryOf.delete(id);
    this.zIndexOf.delete(id);
    this.dirtyBands.add(zIndex);
  }

  public keyOf(id: string): number {
    this.renumber();
    const key = this.keys.get(id);
    if (key === undefined) throw new Error(`Scene depth has no element ${id}`);
    return key;
  }

  /** The key of the last renumber, without renumbering; 0 for an element that has none yet. */
  public peekKey(id: string): number {
    return this.keys.get(id) ?? 0;
  }

  public takeChanged(): string[] {
    this.renumber();
    const ids = [...this.changed];
    this.changed.clear();
    return ids;
  }

  /**
   * The elements whose own zIndex or order was set since the last call. Reassigning keys to make room
   * preserves the relative order of the other elements.
   */
  public takeSet(): string[] {
    const ids = [...this.own];
    this.own.clear();
    return ids;
  }

  /** Returns true only if enabling dense ranks requires rebuilding the current layout. */
  public setDenseKeysRequired(required: boolean): boolean {
    this.denseRequired = required;
    if (!required || this.denseOffsets) return false;
    this.denseOffsets = new Map();
    for (const zIndex of this.bands.keys()) this.dirtyBands.add(zIndex);
    return true;
  }

  public renumber(): void {
    if (this.dirtyBands.size === 0 && !this.widthDirty) return;
    if (!this.denseRequired) this.denseOffsets = undefined;
    if (this.widthDirty) this.width = this.computeWidth();
    if (this.tryResize()) {
      this.resized = undefined;
      this.widthDirty = false;
      return;
    }
    const capacity = this.updateStride();
    this.resized = undefined;
    if (!this.variable && !this.dirtyBands.size && this.highestKey < capacity) return;

    for (const zIndex of this.dirtyBands) this.rebuildBand(zIndex);
    const ordered = [...this.bands.entries()].sort((a, b) => a[0] - b[0]);
    if (this.variable) {
      this.packRanges(ordered);
    } else if (this.denseOffsets) {
      this.assignDenseRanks(ordered, this.denseOffsets);
    } else if (this.highestKey >= capacity || !this.keys.size || !this.placeBetweenNeighbours(ordered, capacity)) {
      // A spare key between neighbours is sufficient for a single move. At full capacity every key is used.
      const spacing = Math.min(2, Math.floor((capacity + 1) / (this.entryOf.size + 1)));
      let key = spacing - 1;
      this.highestKey = -1;
      for (const [, entries] of ordered) {
        for (const entry of entries) {
          this.assignKey(entry, key);
          key += spacing;
        }
      }
    }
    this.dirtyBands.clear();
  }

  private assignDenseRanks(ordered: [number, TEntry[]][], previous: Map<number, number>): void {
    const offsets = new Map<number, number>();
    let offset = 0;
    for (const [zIndex, entries] of ordered) {
      offsets.set(zIndex, offset);
      if (this.dirtyBands.has(zIndex) || previous.get(zIndex) !== offset) {
        for (let rank = 0; rank < entries.length; rank++) this.assignKey(entries[rank], offset + rank);
      }
      offset += entries.length;
    }
    this.denseOffsets = offsets;
    this.highestKey = offset - 1;
  }

  /** A resize leaves the base fixed. Only neighbours reached by the growth need to move. */
  private tryResize(): boolean {
    const id = this.resized;
    if (typeof id !== "string" || this.dirtyBands.size) return false;
    if (this.denseOffsets || this.width === SCENE_DEPTH.MIN_SUB_BITS) return false;
    const count = this.subCounts.get(id) ?? MIN_STRIDE;
    let step = this.step;
    if (!this.variable) {
      const capacity = Math.floor(DEPTH_INDICES / this.entryOf.size);
      if (count <= capacity) {
        const retained = Math.floor(DEPTH_INDICES / (this.highestKey + 1));
        if (retained < Math.max(count, step)) return false;
        this.step = Math.min(retained, 2 ** this.width);
        return true;
      }
      // On entry the multiplier rounds down. Prove that all other roots still fit their old labels.
      step = 2 ** Math.floor(Math.log2(step));
      for (let bits = this.width; 2 ** bits > step; bits--) {
        if ((this.widths[bits] ?? 0) > (bits === this.width ? 1 : 0)) return false;
      }
    }

    const entry = this.entryOf.get(id);
    if (!entry || !this.fitGrowth(entry, count, step)) return false;
    this.step = step;
    this.variable = true;
    return true;
  }

  /** Search by the unique previous key, including roots tied in scene order. Commit only after the run fits. */
  private fitGrowth(entry: TEntry, count: number, step: number): boolean {
    const zIndex = this.zIndexOf.get(entry.id);
    if (zIndex === undefined) return false;
    const band = this.bands.get(zIndex);
    if (!band) return false;
    let lo = 0;
    let hi = band.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (band[mid].key <= entry.key) lo = mid + 1;
      else hi = mid;
    }
    let end = entry.key * step + count;
    let cursor = end;
    let i = lo;
    while (i < band.length && band[i].key * step < end) {
      end += this.subCounts.get(band[i].id) ?? MIN_STRIDE;
      i++;
    }
    if (i === band.length) {
      if (end > DEPTH_INDICES) return false;
      for (const [z, entries] of this.bands) {
        if (z > zIndex && entries[0].key * step < end) return false;
      }
    }
    for (let j = lo; j < i; j++) {
      this.assignKey(band[j], cursor / step);
      cursor += this.subCounts.get(band[j].id) ?? MIN_STRIDE;
    }
    return true;
  }

  private updateStride(): number {
    const wasPacked = this.variable;
    const stride = this.chooseStride();
    this.widthDirty = false;
    if (stride !== undefined) {
      this.step = stride;
      this.variable = false;
      if (wasPacked) {
        this.highestKey = DEPTH_INDICES;
        this.denseOffsets?.clear();
      }
    } else if (!wasPacked) {
      // Reuse existing labels on entry. Dividing an integer index below 2^23 by a power of two
      // is exact in float32, so the shader reconstructs the same integer as the CPU.
      this.step = this.keys.size ? 2 ** Math.floor(Math.log2(this.step)) : 1;
    }
    return Math.floor(DEPTH_INDICES / this.step);
  }

  private packRanges(ordered: [number, TEntry[]][]): void {
    // Spread spare indices on replay. Later keep each base unless the previous interval
    // reaches it or the remaining suffix needs more space. A full budget packs tightly.
    const gap = this.keys.size ? 0 : Math.floor((DEPTH_INDICES - this.rangeSize) / (this.entryOf.size + 1));
    let cursor = gap;
    let latest = DEPTH_INDICES - this.rangeSize;
    for (const [, entries] of ordered) {
      for (const entry of entries) {
        const count = this.subCounts.get(entry.id) ?? MIN_STRIDE;
        const base = Math.min(latest, Math.max(cursor, entry.key * this.step));
        const key = base / this.step;
        if (entry.key !== key) this.assignKey(entry, key);
        cursor = base + count + gap;
        latest += count;
      }
    }
  }

  /** Fixed keys bound a run of newly inserted or moved roots, even when it crosses a band boundary. */
  private placeBetweenNeighbours(bands: [number, TEntry[]][], capacity: number): boolean {
    const updates: { entry: TEntry; key: number }[] = [];
    const pending: TEntry[] = [];
    let lower = -1;
    const fit = (upper: number): boolean => {
      if (upper - lower - 1 < pending.length) return false;
      const spacing = Math.min(2, Math.floor((upper - lower) / (pending.length + 1)));
      for (let i = 0; i < pending.length; i++) {
        const entry = pending[i];
        const previous = this.keys.get(entry.id);
        const key =
          pending.length === 1 && previous !== undefined && lower < previous && previous < upper
            ? previous
            : lower + (i + 1) * spacing;
        updates.push({ entry, key });
      }
      pending.length = 0;
      return true;
    };
    for (const [zIndex, entries] of bands) {
      if (!this.dirtyBands.has(zIndex)) {
        if (pending.length && !fit(entries[0].key)) return false;
        lower = entries[entries.length - 1].key;
        continue;
      }
      for (const entry of entries) {
        if (entry.key === UNASSIGNED_KEY) pending.push(entry);
        else {
          if (pending.length && !fit(entry.key)) return false;
          lower = entry.key;
        }
      }
    }
    if (pending.length && !fit(capacity)) return false;
    for (const { entry, key } of updates) this.assignKey(entry, key);
    return true;
  }

  private assignKey(entry: TEntry, key: number): void {
    entry.key = key;
    this.highestKey = Math.max(this.highestKey, key);
    if (this.keys.get(entry.id) === key) return;
    this.keys.set(entry.id, key);
    this.changed.add(entry.id);
  }

  private countWidth(bits: number, delta: number): void {
    this.widths[bits] = (this.widths[bits] ?? 0) + delta;
    this.widthDirty = true;
  }

  /** The widest width a root needs, at least MIN_SUB_BITS. */
  private computeWidth(): number {
    for (let bits = this.widths.length - 1; bits > SCENE_DEPTH.MIN_SUB_BITS; bits--) {
      if ((this.widths[bits] ?? 0) > 0) return bits;
    }
    return SCENE_DEPTH.MIN_SUB_BITS;
  }

  /**
   * Keep the original layout whenever it fits. Before resorting to per-root offsets, spend the unused fraction
   * of a bit on the uniform stride. This preserves all dense keys across e.g. 512 to 513 at 10,000 roots.
   * Only the overflow and variable layouts scan counts. Custom shaders that observe absolute depth require contiguous ranks.
   */
  private chooseStride(): number | undefined {
    const keys = this.entryOf.size;
    const stride = 2 ** this.width;
    // A previous insertion may have left a gap. Preserve it when a narrower stride still fits every root.
    const slots = Math.max(keys, this.highestKey + 1);
    const keepRanges = this.variable && !this.denseOffsets && this.width > SCENE_DEPTH.MIN_SUB_BITS;
    if (!keepRanges && (this.denseOffsets ? keys : slots) * stride <= DEPTH_INDICES) return stride;
    const available = Math.floor(DEPTH_INDICES / keys);
    let required = keys * MIN_STRIDE;
    let widest = "";
    let most = 0;
    for (const [id, count] of this.subCounts) {
      required += count - MIN_STRIDE;
      if (count > most) {
        widest = id;
        most = count;
      }
    }
    if (required <= DEPTH_INDICES) {
      // Start with gaps on replay if the largest owner has no room for even one more primitive.
      const atLimit = !this.keys.size && most >= available && !this.denseOffsets;
      if (!keepRanges && !atLimit) {
        const retained = Math.floor(DEPTH_INDICES / slots);
        if (!this.denseOffsets && retained >= Math.max(MIN_STRIDE, most)) return retained;
        if (most <= available) return Math.min(stride, available);
      }
      if (!this.denseOffsets) {
        this.variable = true;
        this.rangeSize = required;
        return undefined;
      }
      throw new RangeError("Scene depth: custom shaders require a uniform depth stride");
    }
    throw new RangeError(
      `Scene depth: ${keys} owner elements need ${required} of ${DEPTH_INDICES} depth indices; ` +
        `${widest} has ${most} primitives with its child elements`
    );
  }

  private isCurrent(entry: TEntry, zIndex: number): boolean {
    return this.entryOf.get(entry.id) === entry && this.zIndexOf.get(entry.id) === zIndex;
  }

  private rebuildBand(zIndex: number): void {
    const kept = (this.bands.get(zIndex) ?? []).filter((entry) => this.isCurrent(entry, zIndex));
    const fresh = (this.added.get(zIndex) ?? []).filter((entry) => this.isCurrent(entry, zIndex));
    this.added.delete(zIndex);
    fresh.sort((a, b) => a.order - b.order);
    // Merge; at an equal order the entry set earlier stays first, as an insertion at the upper bound did.
    const merged: TEntry[] = [];
    let i = 0;
    let j = 0;
    while (i < kept.length || j < fresh.length) {
      if (j >= fresh.length || (i < kept.length && kept[i].order <= fresh[j].order)) merged.push(kept[i++]);
      else merged.push(fresh[j++]);
    }
    if (merged.length > 0) this.bands.set(zIndex, merged);
    else this.bands.delete(zIndex);
  }

  /** Throws before anything is modified, so a failing set leaves the element where it was. */
  private assertFits(zIndex: number, previous: number | undefined): void {
    if (this.counts.has(zIndex)) return;
    const freesBand = previous !== undefined && this.counts.get(previous) === 1;
    if (this.counts.size - (freesBand ? 1 : 0) >= MAX_BANDS) {
      throw new RangeError(`Scene depth supports at most ${MAX_BANDS} zIndex bands`);
    }
  }

  private uncount(zIndex: number): void {
    const count = (this.counts.get(zIndex) ?? 0) - 1;
    if (count > 0) this.counts.set(zIndex, count);
    else this.counts.delete(zIndex);
  }
}
