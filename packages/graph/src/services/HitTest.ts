import { signal } from "@preact/signals-core";
import RBush from "rbush";

import { Graph } from "../graph";
import { ESchedulerPriority } from "../lib";
import { Component } from "../lib/Component";
import { Emitter } from "../utils/Emitter";
import { isBlock, noop } from "../utils/functions";
import type { TRect } from "../utils/types/shapes";
import { debounce } from "../utils/utils/schedule";

import { IncrementalBoundingBoxTracker } from "./IncrementalBoundingBoxTracker";
import type { CameraPoint } from "./camera/CameraPoint";

export interface IWithHitTest {
  hitBox: IHitBox;
  zIndex: number;
  setHitBox(minX: number, minY: number, maxX: number, maxY: number, force?: boolean): void;
  onHitBox(shape: HitBoxData): boolean;
  removeHitBox(): void;
}

export type HitBoxData = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  x: number;
  y: number;
};

export interface IHitBox extends HitBoxData {
  update(minX: number, minY: number, maxX: number, maxY: number): void;
  destroy(): void;
  getRect(): [number, number, number, number];
}

/**
 * Hit Testing system with dual architecture for performance optimization:
 *
 * 1. interactiveTree (RBush) - for fast spatial search of elements on click/hover
 * 2. usableRectTracker (IncrementalBoundingBoxTracker) - for optimized calculation of overall bbox
 *
 * This solution allows:
 * - Avoid circular dependencies with boundary elements (affectsUsableRect: false)
 * - Optimize performance for different types of operations
 * - Efficiently handle high-frequency updates (drag operations up to 120fps)
 *
 * Performance benchmark results:
 * - Multiple blocks drag: +62% faster than naive approach 🏆
 * - Single block drag: equal performance
 * - Solution to the problem of recalculating usableRect on every change
 */
export class HitTest extends Emitter<{ update: (hitTest: HitTest) => void }> {
  // RBush tree for interactive elements (spatial search)
  private interactiveTree = new RBush<HitBox>(9);

  private blockRevision = 0;

  /** @internal Block queries stay current when only anchor or connection boxes changed. */
  public get blockIndexRevision(): number {
    return this.blockRevision;
  }

  // Incremental tracker for elements affecting usableRect
  private usableRectTracker = new IncrementalBoundingBoxTracker<HitBox>();

  public readonly $usableRect = signal<TRect>({ x: 0, y: 0, width: 0, height: 0 });

  // Explicit pending flag set by setEntities; cleared when processQueue completes.
  // Avoids the "zero usableRect = unstable" heuristic for entity replacement.
  private readonly $pendingEntitiesUpdate = signal(false);

  // Single queue replaces all complex state tracking
  protected queue = new Map<HitBox, HitBoxData | null>();

  constructor(protected graph: Graph) {
    super();
  }

  /**
   * Check if graph has any elements (blocks or connections)
   * @returns true if graph has elements, false if empty
   */
  private hasGraphElements(): boolean {
    if (!this.graph) {
      return false;
    }
    return (
      this.graph.rootStore.blocksList.$blocks.value.length > 0 ||
      this.graph.rootStore.connectionsList.$connections.value.length > 0
    );
  }

  public get isUnstable() {
    const hasProcessingQueue = this.processQueue.isScheduled() || this.queue.size > 0;
    const hasZeroUsableRect =
      this.$usableRect.value.height === 0 &&
      this.$usableRect.value.width === 0 &&
      this.$usableRect.value.x === 0 &&
      this.$usableRect.value.y === 0;

    // If graph has no elements, it's stable even with zero usableRect
    if (hasZeroUsableRect && !this.hasGraphElements()) {
      return hasProcessingQueue || this.$pendingEntitiesUpdate.value;
    }

    return hasProcessingQueue || hasZeroUsableRect || this.$pendingEntitiesUpdate.value;
  }

  /** @internal Whether hit boxes wait in the queue: queries see them only after it is processed. */
  public hasPendingUpdates(): boolean {
    return this.processQueue.isScheduled() || this.queue.size > 0;
  }

  /**
   * Load array of HitBox items
   * @param items Array of HitBox items to load
   * @returns void
   */
  public load(items: HitBox[]): void {
    // For usableRectTracker use incremental addition (optimal)
    this.usableRectTracker.clear();
    for (const item of items) {
      if (item.affectsUsableRect) {
        this.usableRectTracker.add(item);
      }
    }

    this.interactiveTree.load(items);
    this.blockRevision++;
  }

  /** Disposers of pending waitUsableRectUpdate subscriptions. */
  private readonly readinessWaiters = new Set<() => void>();

  /** Set by destroy(): the graph is torn down and hit-test updates are ignored. */
  private isDestroyed = false;

  // Optimized debounced processing with incremental updates for drag operations
  protected processQueue = debounce(
    () => {
      const interactiveItems = [];
      let blocksChanged = false;

      for (const [item, bbox] of this.queue) {
        blocksChanged ||= isBlock(item.item);
        this.interactiveTree.remove(item);

        if (bbox) {
          let shouldUpdate = true;
          if (item.affectsUsableRect) {
            if (this.usableRectTracker.has(item)) {
              this.usableRectTracker.update(item, bbox);
            } else {
              item.updateRect(bbox);
              shouldUpdate = false;
              this.usableRectTracker.add(item);
            }
          } else {
            this.usableRectTracker.remove(item);
          }
          if (shouldUpdate) {
            item.updateRect(bbox);
          }
          interactiveItems.push(item);
        } else {
          this.usableRectTracker.remove(item);
        }
      }

      this.interactiveTree.load(interactiveItems);
      if (blocksChanged) this.blockRevision++;

      this.queue.clear();
      this.updateUsableRect();
      this.emit("update", this);
      this.$pendingEntitiesUpdate.value = false;
    },
    {
      priority: ESchedulerPriority.LOWEST,
      frameInterval: 1, // run every scheduled lowest frame
    }
  );

  /**
   * Update HitBox item with new bounds
   * @param item HitBox item to update
   * @param bbox New bounds data
   * @param _force Force update flag
   * @returns void
   */
  public update(item: HitBox, bbox: HitBoxData, _force = false): void {
    if (this.isDestroyed) return;
    this.queue.set(item, bbox);
    this.processQueue();
  }

  /**
   * Clear all HitBox items and reset state
   */
  public clear(): void {
    this.processQueue.cancel();
    this.queue.clear();
    this.interactiveTree.clear();
    this.blockRevision++;
    this.usableRectTracker.clear();
    this.updateUsableRect();
    this.$pendingEntitiesUpdate.value = false;
  }

  /**
   * Mark hitTest as pending an entity update (called by setEntities).
   * Makes isUnstable = true until processQueue completes.
   * Does NOT clear usableRectTracker — existing data stays valid.
   * Does NOT eagerly schedule processQueue — it fires naturally when hitbox
   * updates arrive (new components register) or when updateBlock forces a hitbox
   * refresh on existing components. Eager scheduling caused processQueue to run
   * in the same rAF frame as markPendingUpdate (before MEDIUM/component renders),
   * clearing $pendingEntitiesUpdate before new block hitboxes were queued.
   */
  public markPendingUpdate(): void {
    this.$pendingEntitiesUpdate.value = true;
  }

  /**
   * Add new HitBox item
   * @param item HitBox item to add
   */
  public add(item: HitBox): void {
    if (item.destroyed || this.isDestroyed) {
      return;
    }
    this.queue.set(item, item);
    this.processQueue();
  }

  /**
   * Wait for usableRect to become stable and then call callback
   * @param callback Function to call when usableRect becomes stable
   * @returns Unsubscribe function
   */
  public waitUsableRectUpdate(callback: (rect: TRect) => void): () => void {
    // A destroyed graph never becomes ready.
    if (this.isDestroyed) {
      return noop;
    }
    // For empty graphs, immediately call callback with current usableRect
    if (!this.hasGraphElements()) {
      callback(this.$usableRect.value);
      return noop;
    }

    if (this.isUnstable) {
      let cleaned = false;
      const unsubscribers: Array<() => void> = [];
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        this.readinessWaiters.delete(cleanup);
        unsubscribers.forEach((unsubscribe) => unsubscribe());
      };
      this.readinessWaiters.add(cleanup);
      const check = () => {
        if (!this.isUnstable) {
          cleanup();
          // eslint-disable-next-line callback-return
          callback(this.$usableRect.value);
        }
      };
      unsubscribers.push(this.$usableRect.subscribe(check));
      unsubscribers.push(this.$pendingEntitiesUpdate.subscribe(check));
      this.on("update", check);
      unsubscribers.push(() => this.off("update", check));
      return cleanup;
    }
    callback(this.$usableRect.value);
    return noop;
  }

  protected updateUsableRect() {
    // Use optimized tracker for elements affecting usableRect
    const rect = this.usableRectTracker.toJSON();
    const usableRect = {
      x: Number.isFinite(rect.minX) ? rect.minX : 0,
      y: Number.isFinite(rect.minY) ? rect.minY : 0,
      width: Number.isFinite(rect.maxX) ? rect.maxX - rect.minX : 0,
      height: Number.isFinite(rect.maxY) ? rect.maxY - rect.minY : 0,
    };
    if (
      usableRect.x === this.$usableRect.value.x &&
      usableRect.y === this.$usableRect.value.y &&
      usableRect.width === this.$usableRect.value.width &&
      usableRect.height === this.$usableRect.value.height
    ) {
      return;
    }
    this.$usableRect.value = usableRect;
  }

  /**
   * Remove HitBox item
   * @param item HitBox item to remove
   */
  public remove(item: HitBox): void {
    if (this.isDestroyed) return;
    this.queue.set(item, null);
    this.processQueue();
  }

  /**
   * Test hit at specific point
   * @param point Prepared world and canvas coordinates for the same camera state
   * @param pixelRatio Pixel ratio for coordinate conversion
   * @returns Array of hit components
   */
  public testPoint(point: CameraPoint, pixelRatio: number): Component[] {
    return this.testHitBox({
      minX: point.world.x - 1,
      minY: point.world.y - 1,
      maxX: point.world.x + 1,
      maxY: point.world.y + 1,
      x: point.canvas.x * pixelRatio,
      y: point.canvas.y * pixelRatio,
    });
  }

  /**
   * Test hit box intersection with interactive elements
   * @param item Hit box data to test
   * @returns Array of hit components
   */
  public testBox(item: Omit<HitBoxData, "x" | "y">): Component[] {
    // Use interactive elements tree for hit testing
    return this.interactiveTree.search(item).map((hitBox) => hitBox.item);
  }

  /**
   * Subscribe to usableRect updates
   * @param callback Function to call when usableRect changes
   * @returns Unsubscribe function
   */
  public onUsableRectUpdate(callback: (rect: TRect) => void): () => void {
    return this.$usableRect.subscribe(callback);
  }

  /**
   * Get current usableRect value
   * @returns Current usableRect
   */
  public getUsableRect(): TRect {
    return this.$usableRect.value;
  }

  /*
   * Destroy HitTest system: drops pending readiness waiters, clears all items, stops processing
   * and ignores later updates. Terminal; used by graph.unmount().
   * @returns void
   */
  public destroy(): void {
    if (this.isDestroyed) return;
    this.isDestroyed = true;
    // Pending waiters belong to a graph that will never be ready again: drop them without calling.
    Array.from(this.readinessWaiters).forEach((dispose) => dispose());
    this.clear();
    super.destroy();
  }

  /**
   * Test hit box intersection with interactive elements and sort by z-index
   * @param item Hit box data to test
   * @returns Array of hit components sorted by z-index
   */
  /**
   * Test hit box intersection with interactive elements and sort by z-index
   * @param item Hit box data to test
   * @returns Array of hit components sorted by z-index
   */
  public testHitBox(item: HitBoxData): Component[] {
    // Use interactive elements tree for hit testing
    const hitBoxes = this.interactiveTree.search(item);
    const result = [];

    for (let i = 0; i < hitBoxes.length; i++) {
      if (hitBoxes[i].item.onHitBox(item)) {
        result.push(hitBoxes[i].item);
      }
    }

    const scene = (this.graph as Partial<Graph>).scene;
    return result.sort(scene ? (a, b): number => scene.compareOrder(b, a) : compareByZIndex);
  }
}

function compareByZIndex(a: Component, b: Component): number {
  const aZIndex = typeof a.zIndex === "number" ? a.zIndex : -1;
  const bZIndex = typeof b.zIndex === "number" ? b.zIndex : -1;
  if (aZIndex !== bZIndex) return bZIndex - aZIndex;
  const aOrder = typeof a.renderOrder === "number" ? a.renderOrder : -1;
  const bOrder = typeof b.renderOrder === "number" ? b.renderOrder : -1;
  return bOrder - aOrder;
}

export class HitBox implements IHitBox {
  public destroyed = false;

  public maxX = 0;

  public maxY = 0;

  public minX = 0;

  public minY = 0;

  public x = 0;

  public y = 0;

  /**
   * AffectsUsableRect flag uses to determine if the element affects the usableRect
   * If true, the element will be added to the usableRect tracker
   * if false, the element wont affect the usableRect
   */
  public affectsUsableRect = true;

  private rect: [number, number, number, number] = [0, 0, 0, 0];

  protected unstable = true;

  constructor(
    public item: { affectsUsableRect?: boolean } & { zIndex: number } & Component & IWithHitTest,
    protected hitTest: HitTest
  ) {
    this.affectsUsableRect = true;
  }

  /**
   * Update HitBox rectangle data
   * @param rect New rectangle data
   */
  public updateRect(rect: HitBoxData): void {
    this.minX = rect.minX;
    this.minY = rect.minY;
    this.maxX = rect.maxX;
    this.maxY = rect.maxY;
    this.x = rect.x;
    this.y = rect.y;
    this.rect = [this.minX, this.minY, this.maxX - this.minX, this.maxY - this.minY];
    this.unstable = false;
  }

  /**
   * Update HitBox bounds
   * @param minX Minimum X coordinate
   * @param minY Minimum Y coordinate
   * @param maxX Maximum X coordinate
   * @param maxY Maximum Y coordinate
   * @param force Force update even if bounds haven't changed
   */
  public update = (minX: number, minY: number, maxX: number, maxY: number, force?: boolean): void => {
    if (this.destroyed) return;
    // Against the rect set last, which waits in the queue until it runs: a rect that goes back to the applied one
    // before the queue runs (a collapse and an expand, or a re-add, in one frame) must replace the waiting one.
    const [x, y, width, height] = this.rect;
    if (minX === x && minY === y && maxX - minX === width && maxY - minY === height && !force) return;
    this.unstable = true;
    this.rect = [minX, minY, maxX - minX, maxY - minY];
    this.hitTest.update(this, { minX, minY, maxX, maxY, x: this.x, y: this.y }, force);
  };

  /**
   * Get HitBox rectangle as array [x, y, width, height]
   * @returns Rectangle array [x, y, width, height]
   */
  public getRect(): [number, number, number, number] {
    return this.rect;
  }

  /**
   * Remove HitBox from hit testing
   */
  public remove(): void {
    this.hitTest.remove(this);
  }

  /**
   * Destroy HitBox and remove from hit testing
   */
  public destroy(): void {
    this.destroyed = true;
    this.hitTest.remove(this);
  }

  public setAffectsUsableRect(affectsUsableRect: boolean) {
    this.affectsUsableRect = affectsUsableRect;
    if (this.unstable) {
      return;
    }
    this.hitTest.update(this, {
      minX: this.minX,
      minY: this.minY,
      maxX: this.maxX,
      maxY: this.maxY,
      x: this.x,
      y: this.y,
    });
  }
}
