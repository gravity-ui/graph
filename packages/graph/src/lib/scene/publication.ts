import { SceneElementWriter } from "../../components/canvas/scene/SceneElementWriter";
import {
  checkLookLessHitBox,
  checkScenePrimitives,
  reportElementIdConflict,
  reportMissingParent,
} from "../../components/canvas/scene/utils/diagnostics";
import { HAS_NODE_ENV } from "../../utils/development";
import type { TRect } from "../../utils/types/shapes";
import type { TTileRect } from "../culling/TileIndex";

import type { Component, TLevelOutput } from "./Component";
import { placement } from "./lifecycle";
import type { TElementPatch } from "./store/SceneStore";

export type TWritten = TLevelOutput & {
  readonly x: number;
  readonly y: number;
  readonly zIndex: number;
  readonly hidden: boolean;
  readonly parent?: string;
  readonly childOrder: number;
};
export const sceneComponentStats = {
  enabled: false,
  levelMs: 0,
  writeMs: 0,
  levelRuns: 0,
  writes: 0,
  start(): number | undefined {
    return this.enabled ? performance.now() : undefined;
  },
  reset(): void {
    this.levelMs = 0;
    this.writeMs = 0;
    this.levelRuns = 0;
    this.writes = 0;
  },
};

/** Allocated only for a published scene entry. Owns the scene key, style binding
 * and comparison against the committed store, even after an external edit. */
export class Publication extends SceneElementWriter {
  private declare lastHitRect?: TRect;
  public static create(
    view: Component,
    type: string | undefined,
    next: TWritten,
    levels: boolean
  ): Publication | undefined {
    const scene = view.runtime.scene;
    const id = view.getSceneElementId();
    if (view[placement].unmounted) return undefined;
    if (scene.store.get(id)) {
      if (HAS_NODE_ENV && process.env.NODE_ENV !== "production")
        reportElementIdConflict(view.constructor.name, id, scene.store.writerOf(id));
      return undefined;
    }
    if (next.parent !== undefined && !scene.store.get(next.parent)) {
      reportMissingParent(view.constructor.name, next.parent);
      return undefined;
    }
    if (HAS_NODE_ENV && process.env.NODE_ENV !== "production")
      checkScenePrimitives(view.constructor.name, next.primitives);
    const record = new Publication(scene, { id, entityType: type, ...next }, levels ? view : undefined);
    if (view[placement].unmounted) {
      record.dispose();
      return undefined;
    }
    return record;
  }
  public patch(next: TWritten, view: Component): TElementPatch | undefined {
    if (HAS_NODE_ENV && process.env.NODE_ENV !== "production" && this.element.primitives !== next.primitives)
      checkScenePrimitives(view.constructor.name, next.primitives);
    return this.update(next);
  }
  public static changesGeometry(patch: TElementPatch | undefined): boolean {
    return Boolean(
      patch &&
        (patch.x !== undefined || patch.y !== undefined || patch.bounds !== undefined || patch.primitives !== undefined)
    );
  }
  public static check(view: Component, next: TWritten, hasBox: boolean): void {
    checkLookLessHitBox(view.constructor as typeof Component, next, hasBox);
  }
  public worldBounds(next: TWritten): TTileRect | undefined {
    if (!next.primitives.length) return undefined;
    const { x, y, bounds } = next;
    return { minX: x + bounds.minX, minY: y + bounds.minY, maxX: x + bounds.maxX, maxY: y + bounds.maxY };
  }
  public changeHitRect(rect: TRect | undefined): boolean {
    const last = this.lastHitRect;
    if (
      !rect
        ? !last
        : last && rect.x === last.x && rect.y === last.y && rect.width === last.width && rect.height === last.height
    )
      return false;
    this.lastHitRect = rect;
    return true;
  }
}
