import type { TTileRect } from "../../../culling/TileIndex";
import type { TSceneFrame } from "../../renderer/backendTypes";
import type { InstanceRanges } from "../instances/InstanceRanges";
import { TranslucentVisibility } from "../visibility/translucentVisibility";
import type { TSourceVisibility } from "../visibility/translucentVisibility";

import { TranslucentLevels } from "./TranslucentLevels";
import { TranslucentRefinement, coalesceTranslucentRuns, translucentRunOwners } from "./coalesceTranslucent";
import { orderTranslucentChunks } from "./translucentOrder";
import type { TTranslucentOrderCache, TTranslucentPart, TTranslucentRun, TTranslucentSource } from "./translucentOrder";

type TOrderBatch = {
  ranges: InstanceRanges;
  companion?: { ranges: InstanceRanges; kind: "elements" | "subs" };
  pathRecords?: object;
};

export type TOverlapScope = { from: number; to: number; minScale: number; dpr: number; level?: TSceneFrame["level"] };
export type TClipScope = TOverlapScope & { clip: TTileRect };

const EMPTY: readonly never[] = [];

/**
 * Painter order shared by the translucent programs. Physical runs depend on overlap levels and
 * range layout. Visibility filters those runs. Only coalescing depends on the exact ink bounds.
 */
export class TranslucentPlan<B extends TOrderBatch> {
  public readonly levels = new TranslucentLevels();
  public readonly refinement = new TranslucentRefinement();
  public batches: readonly B[] = EMPTY;
  public parts: readonly TTranslucentPart[] = EMPTY;
  public groups: readonly (readonly TTranslucentRun[])[] = EMPTY;
  public coalesced: readonly TTranslucentRun[] = EMPTY;

  private cache: TTranslucentOrderCache = {};
  private readonly sources: TTranslucentSource[] = [];
  private readonly layout: number[] = [];
  private levelRevision = -1;
  private subBits = -1;
  private readonly orderLevelOf = (id: string): number => this.levels.orderLevelOf(id);
  private readonly denseLevelOf = (id: string): number => this.levels.levelOf(id);

  private readonly visible = new TranslucentVisibility();
  private readonly visibility: TSourceVisibility[] = [];
  private readonly visibilityRevisions: number[] = [];
  private readonly bridges: boolean[] = [];
  private activeParts?: readonly TTranslucentPart[];
  private owners: ReturnType<typeof translucentRunOwners> = [];
  private scope?: TClipScope;
  private geometryRevision = -1;

  public get hasGroups(): boolean {
    return this.activeParts !== undefined;
  }

  /** A change of programs forces a dense sort even if the remaining ranges kept their offsets. */
  public invalidateLayout(): void {
    this.layout.length = 0;
    this.subBits = -1;
  }

  public clearGroups(): void {
    this.activeParts = undefined;
    this.groups = EMPTY;
    this.coalesced = EMPTY;
    this.owners.length = 0;
    this.scope = undefined;
    this.visibility.length = this.visibilityRevisions.length = this.bridges.length = 0;
    this.visible.clear();
    this.refinement.clear();
  }

  /** Release drawable commands. Scene writes independently maintain overlap membership. */
  public clearCommands(): void {
    this.cache = {};
    this.batches = EMPTY;
    this.sources.length = 0;
    this.parts = EMPTY;
    this.invalidateLayout();
    this.clearGroups();
  }

  /** Update before uploading: ordering a dense list can move its instances and its companion. */
  public update(batches: readonly B[], subBits: number, keyOf: (id: string) => number): boolean {
    let batchesChanged = batches.length !== this.batches.length;
    let layoutChanged = this.layout.length !== batches.length;
    for (let i = 0; i < batches.length; i++) {
      batchesChanged ||= batches[i] !== this.batches[i];
      layoutChanged ||= batches[i].ranges.layoutRevision !== this.layout[i];
    }
    layoutChanged ||= batchesChanged;
    if (!layoutChanged && this.subBits === subBits && this.levelRevision === this.levels.revision) return false;

    // Prepared draw groups keep this list to detect a program replacement on the next frame.
    if (batchesChanged) this.batches = batches.slice();
    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i];
      const companion = batch.companion?.ranges;
      if (this.sources[i]?.instances !== batch.ranges || this.sources[i].companion !== companion)
        this.sources[i] = { instances: batch.ranges, companion };
    }
    this.sources.length = this.layout.length = batches.length;
    this.cache.levelRevision = this.levels.revision;
    this.cache.changedLevelIds = this.levels.changedLevelIds;
    this.cache.changedLevelRange = this.levels.changedLevelRange;
    this.parts = orderTranslucentChunks(
      this.sources,
      this.orderLevelOf,
      keyOf,
      subBits,
      layoutChanged,
      this.cache,
      this.denseLevelOf
    );
    // The sort itself may advance layout revisions.
    for (let i = 0; i < batches.length; i++) this.layout[i] = batches[i].ranges.layoutRevision;
    this.subBits = subBits;
    this.levelRevision = this.levels.revision;
    this.visibilityRevisions.length = 0;
    return true;
  }

  private updateGroups(frame: TSceneFrame, visibilityOf: (batch: B, frame: TSceneFrame) => TSourceVisibility): boolean {
    const count = this.batches.length;
    let changed = this.activeParts !== this.parts || this.visibilityRevisions.length !== count;
    for (let i = 0; i < count; i++) {
      const batch = this.batches[i];
      const source = visibilityOf(batch, frame);
      changed ||= this.visibilityRevisions[i] !== source.visibilityRevision;
      this.visibility[i] = source;
      this.visibilityRevisions[i] = source.visibilityRevision;
      this.bridges[i] = !batch.pathRecords;
    }
    this.visibility.length = this.visibilityRevisions.length = this.bridges.length = count;
    if (changed) {
      this.groups = this.visible.update(this.parts, this.visibility, this.bridges, this.cache.partGroups);
      this.activeParts = this.parts;
      this.owners.length = 0;
    }
    return changed;
  }

  /** Select the commands for this view after the backend has prepared the current visibility. */
  public select(
    frame: TSceneFrame,
    activity: number,
    geometryRevision: number,
    visibilityOf: (batch: B, frame: TSceneFrame) => TSourceVisibility,
    inkBounds: (id: string, scope: TClipScope, scale: number) => TTileRect | undefined
  ): "raw" | "groups" | "coalesced" {
    const scale = Math.fround(frame.scale);
    if (
      !(scale > 0) ||
      !Number.isFinite(scale) ||
      !this.batches.some((batch) => batch.ranges.layoutRetained && batch.ranges.liveCount > 0)
    )
      return "raw";

    const changed = this.updateGroups(frame, visibilityOf);
    if (changed || this.geometryRevision !== geometryRevision) {
      this.geometryRevision = geometryRevision;
      this.scope = undefined;
      this.refinement.clear();
    }
    const refine = this.refinement.take(frame, activity);
    const scope = this.scope;
    if (!scope && !refine) return "groups";
    const x = Math.fround(frame.x),
      y = Math.fround(frame.y);
    const minX = (-x - 2) / scale,
      minY = (-y - 2) / scale;
    const maxX = (Math.fround(frame.width) - x + 2) / scale,
      maxY = (Math.fround(frame.height) - y + 2) / scale;
    if (!Number.isFinite(minX + minY + maxX + maxY)) return "raw";
    if (
      scope &&
      scale >= scope.from &&
      scale < scope.to &&
      scope.level === frame.level &&
      scope.dpr === frame.dpr &&
      minX >= scope.clip.minX &&
      minY >= scope.clip.minY &&
      maxX <= scope.clip.maxX &&
      maxY <= scope.clip.maxY
    )
      return "coalesced";
    if (!refine) return "groups";

    if (!this.owners.length) this.owners = translucentRunOwners(this.groups, this.batches);
    const padX = (maxX - minX) / 4,
      padY = (maxY - minY) / 4;
    const clip = { minX: minX - padX, minY: minY - padY, maxX: maxX + padX, maxY: maxY + padY };
    const minScale = 2 ** Math.floor(Math.log2(scale));
    const next = { from: minScale, to: 2 * minScale, minScale, level: frame.level, dpr: frame.dpr, clip };
    this.coalesced = coalesceTranslucentRuns(this.owners, clip, (id): TTileRect | undefined =>
      inkBounds(id, next, scale)
    );
    this.scope = next;
    return "coalesced";
  }
}
