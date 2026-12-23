import type { ComponentRuntime } from "../services/scene/ComponentRuntime";

import type { TTileRect } from "./culling/TileIndex";
import { intersects } from "./culling/VisibilityPublication";
import type { Component } from "./scene/Component";
import type { ChildDescriptor } from "./scene/descriptors";

/** The component's own position and pending queue slot. No traversal node or index of siblings. */
export class ScenePlacement {
  public renderOrder = 0;
  public zIndex = 1;
  public boundsMinX = NaN;
  public boundsMinY = NaN;
  public boundsMaxX = NaN;
  public boundsMaxY = NaN;
  public slot = -1;
  public applied = -1;
  public updating = false;
  /** A missing mask preserves the original immediate presentation policy. */
  public declare lod?: number;
  public declare effectiveLod?: number;
  public declare waiting?: boolean;
  public declare pendingBox?: boolean;
  /** A look can extend beyond the interactive bounds before it has any primitives. */
  public declare overhang?: number;
  public declare began?: boolean;
  public declare cleanup?: (() => void)[];
  public declare rollbackListeners?: (() => void)[];
  public register(release: () => void): void {
    if (this.unmounted) release();
    else (this.cleanup ??= []).push(release);
  }
  public unmounted = false;
  public declare key?: string;
  public declare defaultContext?: boolean;
  public declare model?: boolean;
  public declare retained?: boolean;
  public declare ref?: ChildDescriptor["options"]["ref"];
  public declare owned?: Component[];

  constructor(
    public readonly runtime: ComponentRuntime,
    public readonly parent: Component | undefined,
    public readonly depth: number,
    public readonly connection: boolean
  ) {}

  public setBounds(minX: number, minY: number, maxX: number, maxY: number): void {
    this.boundsMinX = minX;
    this.boundsMinY = minY;
    this.boundsMaxX = maxX;
    this.boundsMaxY = maxY;
  }

  public visible(viewport?: TTileRect): boolean {
    return !this.unmounted && intersects(this, viewport);
  }
}
