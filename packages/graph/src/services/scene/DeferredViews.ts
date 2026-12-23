import { TileIndex } from "../../lib/culling/TileIndex";
import type { TTileRect } from "../../lib/culling/TileIndex";
import type { Component } from "../../lib/scene/Component";
import { isOnLevel, unionLevelMasks } from "../../lib/scene/levels";
import { placement, presentExport } from "../../lib/scene/lifecycle";

import type { TSceneLevel } from "./types";

const WORLD = {
  minX: -Number.MAX_SAFE_INTEGER,
  minY: -Number.MAX_SAFE_INTEGER,
  maxX: Number.MAX_SAFE_INTEGER,
  maxY: Number.MAX_SAFE_INTEGER,
};

function visible(view: Component, rect: TTileRect | undefined): boolean {
  const slot = view[placement];
  const parent = slot.parent?.[placement];
  if (!rect || rect.maxX <= rect.minX || rect.maxY <= rect.minY) return true;
  if (parent && !Number.isNaN(parent.boundsMinX) && parent.visible(rect)) return true;
  if (Number.isNaN(slot.boundsMinX)) return !parent || parent.visible(rect);
  const reach = slot.overhang ?? 0;
  return (
    slot.boundsMinX - reach <= rect.maxX &&
    slot.boundsMaxX + reach >= rect.minX &&
    slot.boundsMinY - reach <= rect.maxY &&
    slot.boundsMaxY + reach >= rect.minY
  );
}

function allowed(view: Component, level: TSceneLevel, rect: TTileRect | undefined): boolean {
  return isOnLevel(view[placement].effectiveLod, level) && visibleWithOwner(view, rect);
}

function visibleWithOwner(view: Component, rect: TTileRect | undefined) {
  if (!visible(view, rect)) return false;
  for (let node: Component | undefined = view; node; node = node.getParent())
    if (node.isHiddenForOtherReason()) return false;
  return true;
}

/** One spatial entry per owner of pending views. An off-screen logical child
 * needs neither a scene element nor a registration in the input index. */
export class DeferredViews {
  private readonly pending = new TileIndex<Component>({ tileSize: 1024 });
  private readonly dirty = new Set<Component>();
  private previous?: TTileRect;
  private current?: TTileRect;
  constructor(private readonly viewport: () => TTileRect | undefined) {}
  private level?: TSceneLevel;
  private levels = 0;

  private targetsChanged = false;
  public revision = 0;

  public invalidateTargets(): void {
    this.targetsChanged = true;
  }
  public changed(view: Component): void {
    this.dirty.add(view.getParent() ?? view);
  }
  public remove(view: Component): void {
    this.pending.delete(view);
    this.dirty.delete(view);
    const parent = view[placement].parent;
    if (view[placement].waiting && parent && !parent[placement].unmounted) this.dirty.add(parent);
    if (view[placement].effectiveLod !== undefined && !view[placement].waiting) this.invalidateTargets();
  }
  public ready(view: Component, level: TSceneLevel): boolean {
    this.changed(view);
    if (!isOnLevel(view[placement].effectiveLod, level)) return false;
    return visibleWithOwner(view, (this.current ??= this.viewport()));
  }

  /** Refresh bounds once, after all siblings have laid out their ports. */
  public commit(): void {
    if (this.targetsChanged) {
      this.targetsChanged = false;
      this.revision++;
    }
    for (const owner of this.dirty) {
      const slot = owner[placement];
      if (slot.unmounted) continue;
      let minX = slot.boundsMinX,
        minY = slot.boundsMinY,
        maxX = slot.boundsMaxX,
        maxY = slot.boundsMaxY;
      let mask = !slot.parent && slot.waiting ? slot.effectiveLod ?? 0 : 0;
      if (slot.owned)
        for (const child of slot.owned) {
          const c = child[placement];
          if (!c.waiting || !c.effectiveLod || c.unmounted) continue;
          if (mask !== c.effectiveLod) mask = mask ? unionLevelMasks(mask, c.effectiveLod) : c.effectiveLod;
          if (Number.isNaN(c.boundsMinX)) continue;
          const reach = c.overhang ?? 0;
          if (Number.isNaN(minX)) {
            minX = c.boundsMinX - reach;
            minY = c.boundsMinY - reach;
            maxX = c.boundsMaxX + reach;
            maxY = c.boundsMaxY + reach;
          } else {
            minX = Math.min(minX, c.boundsMinX - reach);
            minY = Math.min(minY, c.boundsMinY - reach);
            maxX = Math.max(maxX, c.boundsMaxX + reach);
            maxY = Math.max(maxY, c.boundsMaxY + reach);
          }
        }
      if (mask) {
        if (mask !== this.levels) this.levels = unionLevelMasks(this.levels, mask);
        this.pending.set(owner, minX, minY, maxX, maxY);
      } else this.pending.delete(owner);
    }
    this.dirty.clear();
    this.current = undefined;
    if (!this.pending.size) this.levels = 0;
  }
  private candidates(level: TSceneLevel, rect: TTileRect | undefined, visit: (view: Component) => void): void {
    if (!isOnLevel(this.levels, level)) return;
    const query = rect && rect.minX < rect.maxX && rect.minY < rect.maxY ? rect : WORLD;
    this.pending.query(query, (owner) => {
      const slot = owner[placement];
      if (!slot.parent && slot.waiting && allowed(owner, level, rect)) visit(owner);
      if (slot.owned)
        for (const child of slot.owned) {
          if (child[placement].waiting && allowed(child, level, rect)) visit(child);
        }
    });
  }
  public reveal(level: TSceneLevel, rect?: TTileRect): void {
    this.current = rect;
    const previous = this.previous;
    if (
      level === this.level &&
      previous?.minX === rect?.minX &&
      previous?.maxX === rect?.maxX &&
      previous?.minY === rect?.minY &&
      previous?.maxY === rect?.maxY
    )
      return;
    if (this.level !== level) this.invalidateTargets();
    this.previous = rect;
    this.level = level;
    this.candidates(level, rect, (view) => view.performRender());
  }

  /** Register undo operations alongside the other GraphScene export preparers. */
  public prepareExport(level: TSceneLevel, rect: TTileRect, undo: (() => void)[]): void {
    const views: Component[] = [];
    this.candidates(level, rect, (view) => views.push(view));
    views.sort((a, b) => a[placement].depth - b[placement].depth);
    for (const view of views) if (!view[placement].unmounted) view[presentExport](undo);
  }
}
