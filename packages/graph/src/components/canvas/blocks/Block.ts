import { computed } from "@preact/signals-core";
import type { ReadonlySignal } from "@preact/signals-core";
import isObject from "lodash/isObject";

import type { Graph } from "../../../graph";
import type { TTileRect } from "../../../lib/culling/TileIndex";
import { Component, isWithinComponent, pointerTargetAfter } from "../../../lib/scene/Component";
import type { ChildInputs, ComponentDispatchEvent, ComponentProps } from "../../../lib/scene/Component";
import { GraphComponent } from "../../../lib/scene/GraphComponent";
import type { ChildDescriptor } from "../../../lib/scene/descriptors";
import { isOnLevel, levelMaskOf, levelsOf, unionLevelMasks } from "../../../lib/scene/levels";
import {
  arrange,
  describeChildren,
  identity,
  placement,
  readModel,
  refreshEnvironment,
  releaseModel,
} from "../../../lib/scene/lifecycle";
import type { TScenePrimitive } from "../../../lib/scene/types";
import { DragContext, DragDiff } from "../../../services/drag";
import { observesEvent } from "../../../services/events/GraphEventListeners";
import type { GraphClickEvent } from "../../../services/input/press";
import type { TSceneLevel } from "../../../services/scene/types";
import { ESelectionStrategy } from "../../../services/selection";
import type { TStyleParts } from "../../../services/styles/types";
import { TGraphSettingsConfig } from "../../../store";
import { EAnchorType } from "../../../store/anchor/Anchor";
import { BlockState, IS_BLOCK_TYPE, LINEAR_ANCHOR_LIMIT, TBlockId } from "../../../store/block/Block";
import { PortState } from "../../../store/connection/port/Port";
import { createAnchorPortId, createBlockPointPortId } from "../../../store/connection/port/utils";
import { ECanDrag } from "../../../store/settings";
import { HAS_NODE_ENV } from "../../../utils/development";
import { isMetaKeyEvent } from "../../../utils/functions";
import { TPoint, TRect } from "../../../utils/types/shapes";
import { Anchor, BoundAnchor } from "../anchors";
import type { AnchorDescription, TAnchor, TAnchorClass, TAnchorProps } from "../anchors";
import { STOCK_ANCHORS, anchorLimitsOf, describeAnchorClasses } from "../anchors/utils/anchorLayout";
import type { TAnchorLook, TResolvedAnchorClasses } from "../anchors/utils/anchorLayout";
import { TGraphLayerContext } from "../layers/graphLayer/GraphLayer";
import { sameComponentInputs, sameInputs, sameSymbolInputs } from "../scene/utils/sceneEquality";

import { warnLegacyMembers } from "./utils/blockWarnings";

export type BlockInputs<M, S> = ChildInputs<S, TBlockProps, M>;
export type TBlockSettings = {
  /** Phantom blocks are blocks whose dimensions and position
   * are not taken into account when calculating the usable rect.
   *
   * @deprecated phantom blocks are not used anymore. Please create an issue if you need this feature.
   */
  phantom?: boolean;
};

export function isTBlock(block: unknown): block is TBlock {
  return isObject(block);
}

export type TBlock<T extends Record<string, unknown> = {}> = {
  id: TBlockId;
  is: string;
  x: number;
  y: number;
  group?: string;
  width: number;
  height: number;
  name: string;
  anchors?: TAnchor[];
  settings?: TBlockSettings;
  meta?: T;
};

export type TBlockProps = ComponentProps & {
  id: TBlockId;
  font?: string;
};

declare module "../../../graphEvents" {
  interface GraphEventsDefinitions {
    "block-drag-start": {
      nativeEvent: PointerEvent;
      block: TBlock;
    };

    "block-drag": {
      nativeEvent: PointerEvent;
      block: TBlock;
      x: number;
      y: number;
    };

    "block-drag-end": {
      nativeEvent: PointerEvent;
      block: TBlock;
    };
  }
}

export type BlockViewState = {
  zIndex: number;
  order: number;
};

/**
 * Options of a block view drawn on behalf of another view, such as the minimap. Without them a view follows the
 * main view's level of detail.
 */
export type TBlockViewOptions = {
  /** Whether to draw the block's name. */
  text?: boolean;
};

/** What an HTML view of a block asks for (`Block.delegateRender`). */
export type THtmlViewRequest = {
  /** Whether the scene keeps drawing the block while the view holds it (graph-react's `canvasVisible`). */
  readonly canvasVisible: boolean;
};

/** Text, border and threshold constants of the default look. */
export type TBlockLook = { fontSize: number; padding: number; borderWidth: number; textMinScale: number };

type TBlockConstants = { readonly look: Readonly<TBlockLook>; readonly zIndex: number };

/** The default look of one view: minimalistic and schematic share `full`; `detailed` has no title. */
type TDefaultLook = {
  readonly width: number;
  readonly height: number;
  readonly name: string;
  readonly look: Readonly<TBlockLook>;
  readonly full: readonly TScenePrimitive[];
  readonly detailed: readonly TScenePrimitive[];
};

const HALO_GAP = 12;
const BADGE_INSET = 16;
const BADGE_RADIUS = 8;
const blockConstants = new WeakMap<Graph, ReadonlySignal<TBlockConstants>>();

/** Local drawings move with their owner. A world-space look can opt into a different predicate. */
function sameBlockInputs(a: TBlock, b: TBlock): boolean {
  if (a === b) return true;
  for (const key in a) {
    if (key !== "x" && key !== "y" && (!(key in b) || !Object.is(Reflect.get(a, key), Reflect.get(b, key))))
      return false;
  }
  for (const key in b) if (!(key in a)) return false;
  return sameSymbolInputs(a, b);
}

type TExportPort = {
  readonly anchorId: string;
  readonly port: PortState;
  readonly owner: PortState["owner"];
  readonly lookup: boolean | undefined;
};

/**
 * The default look's constants and the block bucket, one computed per graph. It reads the whole constants
 * and settings, but keeps its object while the values are equal, so a settings change that does not touch them
 * (`camera.navigation`, `renderer`, an inline settings object from React) keeps the prepared block primitives.
 */
function blockConstantsOf(graph: Graph): ReadonlySignal<TBlockConstants> {
  let constants = blockConstants.get(graph);
  if (!constants) {
    let last: TBlockConstants | undefined;
    constants = computed((): TBlockConstants => {
      const { block, text } = graph.$graphConstants.value;
      const { scaleFontSize } = graph.rootStore.settings.$settings.value;
      const look = {
        fontSize: Math.round(text.BASE_FONT_SIZE * scaleFontSize),
        padding: text.PADDING,
        borderWidth: block.BORDER_WIDTH,
        textMinScale: block.SCALES[0],
      };
      const nextLook = last && sameInputs(last.look, look) ? last.look : Object.freeze(look);
      if (last && last.look === nextLook && last.zIndex === block.DEFAULT_Z_INDEX) return last;
      last = Object.freeze({ look: nextLook, zIndex: block.DEFAULT_Z_INDEX });
      return last;
    });
    blockConstants.set(graph, constants);
  }
  return constants;
}

/**
 * A retained block. Level methods describe its look, and the theme styles its element for selection, dragging and
 * hover. Anchors are child elements of the block. GraphLayer hosts the component for events, hit tests and drags.
 */
export class Block<
  T extends TBlock = TBlock,
  Local extends Record<string, unknown> = Record<string, unknown>,
  Props extends TBlockProps = TBlockProps,
> extends GraphComponent<Props, Local, TGraphLayerContext, T> {
  public static IS = IS_BLOCK_TYPE;
  public static override entityType = "block";

  /**
   * Part names style rules can set for blocks; a type brand only, never set at runtime. A subclass adds parts by
   * redeclaring it: `public declare readonly __styleParts?: TStyleParts<"body" | "border" | "title" | "icon">`.
   */
  public declare readonly __styleParts?: TStyleParts<"body" | "border" | "title" | "halo" | "badge">;

  public cursor?: string = "pointer";

  // from controller mixin
  public readonly isBlock = true;

  public declare context: TGraphLayerContext;

  public declare props: Props;

  public connectedState: BlockState<T>;

  protected declare lastDragEvent?: PointerEvent;

  protected declare startDragCoords?: number[];

  /**
   * True when the block is fully hidden by CollapsibleGroup (hitbox removed). The handover (`isRenderDelegated()`:
   * `setRenderDelegated` or an HTML view's hold) also hides the block's scene element and makes isVisible() return
   * false, but keeps the hitbox.
   */
  private blockHidden = false;

  private declare defaultLookCache?: TDefaultLook;

  /**
   * Whether this block has created its anchor components. They are created lazily (user decision, 2026-11-14): once
   * the camera shows the block at a level that draws anchors (`shouldCreateAnchors`), and kept until its anchor list
   * changes, `useBlocksAnchors` turns off or the block unmounts. Until then the block owns and positions their ports.
   */
  private anchorsCreated = false;

  /** How far its anchor points lie outside its rect at most (`updatePortPositions`): part of the lazy view test. */
  private anchorOverflow = 0;

  /** Latest successful selection, in anchor order. Stock blocks use the shared STOCK_ANCHORS. */
  private declare resolvedAnchorClasses?: TResolvedAnchorClasses;

  /** Whether block data `getAnchorClass` may read changed since the classes were read. */
  private anchorClassesDirty = true;

  /** Whether the current failure of `getAnchorClass` was reported. */
  private anchorClassErrorReported = false;

  /** The ids of the anchor list last seen, to release the ports of anchors that leave it. */

  /**
   * Whether this block holds anchor components an export created (`createExportAnchors`) that the lazy rule would not
   * have created. `updateChildren` keeps returning them until the export releases them (`releaseExportAnchors`).
   */
  private exportAnchors = false;

  /** The anchor ports' owner and lookup before an export created their components; restored when it drops them. */
  private declare exportPorts?: readonly TExportPort[];

  /** The HTML views holding this block (`delegateRender`), each its own record; created on the first hold. */
  private declare htmlViews?: THtmlViewRequest[];

  /** Follows `$level` while an HTML view holds the block: a level change re-derives the handover. */
  private declare unwatchLevel?: () => void;

  protected currentState(): T {
    return this.connectedState.$state.value;
  }

  /** The current selection is independent of both local state and the last committed model. */
  public isSelected(): boolean {
    return this.connectedState.isSelected();
  }

  private declare viewState?: ReadonlySignal<BlockViewState>;
  public get $viewState() {
    return (this.viewState ??= this.createViewState());
  }
  constructor(props: Props, parent?: Component) {
    super(props, parent);
    if (HAS_NODE_ENV && process.env.NODE_ENV !== "production") warnLegacyMembers(this.constructor, Block);
    this.connectedState = this.getConnectedState(props.id);
    this.model = this.connectedState.$state.peek();
    this.connectedState.setViewComponent(this);
  }
  public override [readModel](): T {
    return this.connectedState.$state.peek();
  }
  public override getEntityBinding() {
    return this.connectedState;
  }

  public get tags() {
    return this.graph.scene.tags.peekOf("block", this.model.id);
  }
  public getEntityId(): TBlockId {
    return this.props.id;
  }

  public getGeometry(): TRect {
    return {
      x: this.model.x,
      y: this.model.y,
      width: this.model.width,
      height: this.model.height,
    };
  }

  protected override getHitBoxRect(): TRect {
    return this.connectedState.$geometry.value;
  }

  protected override isRenderAllowed(): boolean {
    if (this.blockHidden || this.isRenderDelegated()) return false;
    return super.isRenderAllowed();
  }

  public getConfigFlag<K extends keyof TGraphSettingsConfig>(flagPath: K): TGraphSettingsConfig[K] {
    return this.context.graph.rootStore.settings.getConfigFlag(flagPath);
  }

  private getConnectedState(id: TBlockId): BlockState<T> {
    const blockState = this.context.graph.rootStore.blocksList.getBlockState(id);
    if (!blockState) throw new Error(`Cannot bind Block to missing block ${id}`);
    // The registered custom block declares its data shape; the caller owns that contract.
    return blockState as BlockState<T>;
  }

  /** Removed addresses must not resolve to an earlier binding before reconciliation. */
  private declare removedAnchors?: string[];
  public noteRemovedAnchor(anchor: TAnchor): void {
    const { id } = anchor;
    const old = this.ports.get(createAnchorPortId(this.props.id, id))?.owner;
    if (old instanceof Anchor) old.detachBinding(anchor);
    (this.removedAnchors ??= []).push(id);
  }

  private setAnchorPortsLookup(lookup: boolean): void {
    this.connectedState.$anchors.peek().forEach((anchor) => {
      const port = this.ports.get(createAnchorPortId(this.model.id, anchor.id));
      if (port?.owner === this && port.lookup !== lookup) port.updatePort({ lookup });
    });
  }

  /**
   * Releases the ports of anchors that left the list. The block claims every anchor port and owns it until the
   * anchor's component exists (lazy anchors), so without this a connection to a removed anchor without a component
   * would keep drawing at the anchor's last point. A removed anchor's component gives its port up in its own unmount.
   */

  private hasCustomPortLayout(): boolean {
    const base = Block.prototype;
    return (
      this.updatePortPositions !== base.updatePortPositions ||
      this.getAnchorPosition !== base.getAnchorPosition ||
      this.getConnectionPoint !== base.getConnectionPoint ||
      this.getConnectionAnchorPosition !== base.getConnectionAnchorPosition
    );
  }

  public override [refreshEnvironment](previous: TGraphLayerContext): void {
    if (previous.constants !== this.context.constants || previous.colors !== this.context.colors) {
      this.anchorClassesDirty = true;
      this.childrenDirty = true;
    }
    super[refreshEnvironment](previous);
  }

  /** Shared settings are compared once by BlockViews, not observed by each block. */
  public refreshSettings(anchorsChanged: boolean, fontChanged: boolean): void {
    if (anchorsChanged) {
      this.setAnchorPortsLookup(!this.getConfigFlag("useBlocksAnchors"));
      this.childrenDirty = true;
      this.performRender();
    }
    if (fontChanged) this.invalidate();
  }

  public override [arrange](prev: ChildInputs<Local, Props, T>, changed: boolean, tags: boolean): void {
    const first = this.anchorClassesDirty;
    if (prev.model.anchors !== this.model.anchors || this.removedAnchors) {
      this.anchorsCreated = false;
      this.childrenDirty = true;
    }
    if (
      tags ||
      (changed &&
        this.picksAnchorClasses() &&
        (!sameBlockInputs(prev.model, this.model) ||
          (this.shouldUpdateChildren !== Block.prototype.shouldUpdateChildren &&
            (prev.model.x !== this.model.x || prev.model.y !== this.model.y)) ||
          !sameComponentInputs(prev.state, this.state) ||
          !sameComponentInputs(prev.props, this.props)))
    )
      this.anchorClassesDirty = true;
    if (first || tags || prev.model !== this.model || (changed && this.hasCustomPortLayout())) {
      if (this.removedAnchors) {
        for (const id of this.removedAnchors) {
          if (this.connectedState.getAnchorData(id)) continue;
          const portId = createAnchorPortId(this.props.id, id);
          this.ports.delete(portId);
          this.context.graph.rootStore.connectionsList.releasePort(portId, this);
        }
        this.removedAnchors = undefined;
      }
      this.updateHitBox(this.connectedState.$geometry.peek());
      this.updatePortPositions();
    }

    this.syncAnchorClasses();
    // Lazy anchors: a block that mounted, moved or was shown in view at a level that draws anchors creates them in
    // this update, so they draw in the frame that first draws it. The camera's view test (`Blocks`) covers camera and
    // level changes. Cheapest checks first: a walked block runs this in every frame until it has them.
    if (!this.anchorsCreated && !this.childrenDirty && this.isAnchorsAllowed() && this.shouldCreateAnchors()) {
      this.childrenDirty = true;
    }
  }

  /** @internal A camera change can skip the stock request while a block has its anchors or has none to create. */
  public canSkipAnchorRequest(): boolean {
    return (
      this.requestAnchors === Block.prototype.requestAnchors &&
      (this.anchorsCreated ||
        (this.isAnchorsAllowed === Block.prototype.isAnchorsAllowed && !this.model.anchors?.length))
    );
  }

  /**
   * @internal The camera's view test (`Blocks`) found this block in view at a level that draws anchors: its next
   * update creates its anchor components. Returns false, asking for nothing, when it has them, has none to create, or
   * its own test says no (the search found it at the edge of the view, for example).
   */
  public requestAnchors(): boolean {
    if (this.anchorsCreated || !this.isAnchorsAllowed() || !this.shouldCreateAnchors()) return false;
    this.performRender();
    return true;
  }

  /**
   * Whether this block creates its anchor components now: it is not hidden by a collapsed group, the scene level is
   * one its anchor classes are created on (`Anchor.CREATION_LEVELS`), and the camera shows the block, one of its
   * anchor points, or the look of an anchor (the `LOOK_EXTENT` of its class, as an export reads it). A camera without a
   * size (a graph not laid out yet) counts as showing every block. Override it to create anchors on other terms; it is
   * asked in the block's updates and after camera changes that show it.
   */
  protected shouldCreateAnchors(): boolean {
    if (this.blockHidden) return false;
    const graph = this.context.graph;
    const levels =
      this.picksAnchorClasses() && !this.resolvedAnchorClasses ? anchorLimitsOf(graph).levels : this.getAnchorLevels();
    if (!isOnLevel(levels, graph.scene.$level.peek())) return false;
    const camera = this.context.camera;
    const { relativeWidth, relativeHeight } = camera.getCameraState();
    if (relativeWidth <= 0 || relativeHeight <= 0) return true;
    const { x, y, width, height } = this.connectedState.$geometry.peek();
    // Anchor points outside the rect (a short block with many anchors) and the anchors' look count as part of the
    // block: a dot whose point lies just outside the view still shows at its edge.
    const limits = anchorLimitsOf(graph);
    const reach = this.anchorLook()?.reach ?? Math.max(STOCK_ANCHORS.reach, limits.reach);
    if (reach > limits.reach) limits.reach = reach;
    const out = this.anchorOverflow + reach;
    return camera.isRectVisible(x - out, y - out, width + 2 * out, height + 2 * out);
  }

  /**
   * @internal An export (`graph.scene.toImage()`, through `Blocks`) makes its picture independent of where the camera
   * has been: this creates, through the normal lifecycle (`getAnchorClass`, the level methods, tags and styles), the
   * anchor components this block does not have, when its anchors can reach the export's `rect` (world units) and draw
   * on `level`. They can reach it when the block's rect, widened by its anchor overflow and by the `LOOK_EXTENT` of its
   * anchor classes, meets it. Their elements and style bindings exist when it returns; nothing else of the tree is
   * applied. Skipped for a block that has its anchor components, has no anchors, is hidden (a collapsed group, or drawn
   * by React: its element is hidden) or is not mounted, and while `useBlocksAnchors` is off. Returns whether it created
   * any: the export then calls `releaseExportAnchors()`.
   *
   * Throws when it would have to create them while this block's own update runs (the export was called from one of its
   * lifecycle hooks): entering that update again would run its hooks twice.
   */
  public createExportAnchors(rect: TTileRect, level: TSceneLevel): boolean {
    // Handed over to HTML (`setRenderDelegated`, an HTML view's hold) or hidden: its element is not drawn.
    const notDrawn = this.blockHidden || this.hidden || this.isRenderDelegated();
    if (this.anchorsCreated || this.exportAnchors || notDrawn || !this.isMounted()) return false;
    const anchors = this.connectedState.$anchors.peek();
    if (anchors.length === 0 || !this.getConfigFlag("useBlocksAnchors")) return false;
    if (!this.anchorsShowIn(rect, level)) return false;
    if (this[placement].updating) {
      throw new Error(
        `graph.scene.toImage() cannot create the anchors of block ${String(this.props.id)} from that block's own ` +
          "update: it was called from one of the block's lifecycle hooks (stateChanged, willIterate, ...) while the " +
          "block has no anchor components. Export outside that block's update, for example from an event handler or " +
          "a layer's render()."
      );
    }
    this.exportPorts = anchors.map((anchor) => {
      const port = this.ensureAnchorPort(anchor.id);
      return { anchorId: anchor.id, port, owner: port.owner, lookup: port.lookup };
    });
    this.exportAnchors = true;
    this.childrenDirty = true;
    this.performRender();
    try {
      // The block's own update first (its element, then its children), then the anchors' first updates.
      this.runtime.applyNow(this, 3);
    } catch (error) {
      try {
        this.releaseExportAnchors();
      } catch (cleanupError) {
        console.error(`${this.constructor.name}: dropping the anchors an export created failed`, cleanupError);
      }
      throw error;
    }
    if (this.anchorsCreated || !this.isAnchorsAllowed()) {
      // The lazy rule created them in this update (the camera shows the block): they stay, as lazy anchors.
      this.exportAnchors = false;
      this.exportPorts = undefined;
      return false;
    }
    return true;
  }

  /**
   * @internal Drops the anchor components `createExportAnchors()` created, through the normal reconcile (each anchor's
   * unmount gives its port back to the block), and restores the owner and lookup their ports had before. Anchors the
   * lazy rule wants by now (the camera shows the block at a level that draws anchors) stay, as lazy anchors.
   */
  public releaseExportAnchors(): void {
    if (!this.exportAnchors) return;
    this.exportAnchors = false;
    const ports = this.exportPorts;
    this.exportPorts = undefined;
    this.childrenDirty = true;
    this.performRender();
    this.runtime.applyNow(this, 3);
    // An unmounted block released its ports itself.
    if (this.anchorsCreated || !ports || !this.isMounted()) return;
    for (const { anchorId, port, owner, lookup } of ports) {
      // An anchor removed meanwhile released its port; a kept one gets back what it had.
      if (!this.connectedState.getAnchorData(anchorId)) continue;
      if (port.owner !== owner) {
        if (owner) port.setOwner(owner);
        else port.removeOwner();
      }
      if (port.lookup !== lookup) port.updatePort({ lookup });
    }
  }

  /** @internal How far its anchor points lie outside its rect at most (`Blocks` recomputes the graph's largest). */
  public getAnchorOverflow(): number {
    return this.anchorOverflow;
  }

  /** @internal How far the look of its selected anchor classes reaches now (`Blocks` recomputes the graph's largest). */
  public getAnchorReach(): number {
    return this.resolvedAnchorClasses?.reach ?? STOCK_ANCHORS.reach;
  }

  /**
   * Whether these anchors can show in an export of `rect` at `level`: the block's rect, widened by its anchor overflow
   * and by the largest `LOOK_EXTENT` of their classes, meets it, and one of their classes draws on the level.
   */
  private anchorsShowIn(rect: TTileRect, level: TSceneLevel): boolean {
    // Pending data may choose a wider class or one that draws on another level.
    const look = this.anchorLook();
    if (!look) return true;
    if (!look.hasCustomClass && !Anchor.drawsOnLevel(Anchor, level)) return false;
    const { x, y, width, height } = this.connectedState.$geometry.peek();
    const out = this.anchorOverflow + look.reach;
    return (
      x - out <= rect.maxX && x + width + out >= rect.minX && y - out <= rect.maxY && y + height + out >= rect.minY
    );
  }

  /**
   * Whether an update of this block is pending: new props or state not applied yet, or its queued update. What a
   * `getAnchorClass` override reads (`this.state`, `this.props`) may be stale then.
   */
  private hasPendingUpdate(): boolean {
    return this[placement].slot >= 0;
  }

  private anchorLook(): TAnchorLook | undefined {
    if (!this.picksAnchorClasses()) return STOCK_ANCHORS;
    return this.anchorClassesDirty || this.hasPendingUpdate() ? undefined : this.resolvedAnchorClasses;
  }

  /** Whether this block's class overrides `getAnchorClass`; without an override every anchor is an `Anchor`. */
  private picksAnchorClasses(): boolean {
    return (
      this.describeAnchor !== Block.prototype.describeAnchor || this.getAnchorClass !== Block.prototype.getAnchorClass
    );
  }

  /**
   * Reads the anchor classes from the block's applied data (`getAnchorClass`) after it changed (a move excepted), in
   * the block's update: their reach and creation levels widen the camera's lazy search, an offscreen
   * block's too, and a change of the chosen classes reconciles the anchors, so each component has the class chosen now.
   */
  private declare anchorLevels?: (number | undefined)[];
  private declare anchorInputs?: readonly (ComponentProps | undefined)[];
  private syncAnchorClasses(): void {
    if (!this.anchorClassesDirty) return;
    this.anchorClassesDirty = false;
    if (!this.picksAnchorClasses()) return;
    let list: TAnchorClass[];
    try {
      const data = this.connectedState.$anchors.peek();
      if (this.describeAnchor !== Block.prototype.describeAnchor) {
        let levels: (number | undefined)[] | undefined;
        let inputs: (ComponentProps | undefined)[] | undefined;
        list = data.map((anchor, index) => {
          const description = this.describeAnchor(anchor);
          const props = description.props;
          if (description.options.lod !== undefined)
            (levels ??= new Array<number | undefined>(data.length).fill(undefined))[index] = levelMaskOf(
              description.options.lod
            );
          if (props && Reflect.ownKeys(props).length) (inputs ??= new Array(data.length))[index] = props;
          return description.klass;
        });
        const before = this.anchorLevels;
        if (before?.length !== levels?.length || levels?.some((mask, i) => mask !== before?.[i]))
          this.childrenDirty = true;
        this.anchorLevels = levels;
        this.anchorInputs = inputs;
      } else list = data.map((anchor) => this.getAnchorClass(anchor));
    } catch (error) {
      if (!this.anchorClassErrorReported) {
        this.anchorClassErrorReported = true;
        const fallback = this.resolvedAnchorClasses
          ? "the block keeps the anchor classes it read before"
          : "until it returns classes, the block uses the graph's anchor reach and creation levels";
        console.error(
          `${this.constructor.name} (block ${String(this.props.id)}): getAnchorClass() threw; ${fallback}`,
          error
        );
      }
      return;
    }
    this.anchorClassErrorReported = false;
    const previous = this.resolvedAnchorClasses?.list;
    const next = describeAnchorClasses(list);
    this.resolvedAnchorClasses = next;
    const limits = anchorLimitsOf(this.context.graph);
    limits.reach = Math.max(limits.reach, next.reach);
    limits.levels = unionLevelMasks(limits.levels, next.levels);
    if (
      (this.anchorsCreated || this.anchorLevels) &&
      previous &&
      (previous.length !== list.length || previous.some((klass, i) => klass !== list[i]))
    ) {
      this.childrenDirty = true;
    }
  }

  /** @internal The creation levels last read from this block, used when rebuilding the graph's limits. */
  public getAnchorLevels(): number {
    return this.resolvedAnchorClasses?.levels ?? STOCK_ANCHORS.levels;
  }

  /** Moving a block translates its local primitives. A subclass drawing from world x/y can opt into rebuilding. */
  protected override shouldRebuildDrawing(
    prev: ChildInputs<Local, Props, T>,
    next: ChildInputs<Local, Props, T>
  ): boolean {
    if (this.constructor === Block)
      return (
        prev.model.width !== next.model.width ||
        prev.model.height !== next.model.height ||
        prev.model.name !== next.model.name
      );
    return (
      !sameBlockInputs(prev.model, next.model) ||
      !sameComponentInputs(prev.state, next.state) ||
      !sameComponentInputs(prev.props, next.props)
    );
  }
  protected override shouldUpdateChildren(
    prev: ChildInputs<Local, Props, T>,
    next: ChildInputs<Local, Props, T>
  ): boolean {
    if (
      this.updateChildren === Block.prototype.updateChildren &&
      this.describeAnchor === Block.prototype.describeAnchor &&
      this.getAnchorProps === Block.prototype.getAnchorProps
    )
      return false;
    return (
      !sameBlockInputs(prev.model, next.model) ||
      !sameComponentInputs(prev.state, next.state) ||
      !sameComponentInputs(prev.props, next.props)
    );
  }
  protected get blockLook(): Readonly<TBlockLook> {
    return blockConstantsOf(this.context.graph).peek().look;
  }

  /**
   * Halo and badge (hidden by the theme), body, border and the title from `SCALES[0]`. Also today's minimalistic look,
   * as `renderMinimalisticBlock` drew `renderSchematicView`: `Block` defines no `minimalistic`, so the level takes this
   * list (`encodeLevels`' fallback), and a subclass that overrides only `schematic` changes both levels with one list.
   */
  protected override schematic(): readonly TScenePrimitive[] {
    return this.defaultLook().full;
  }

  /** The detailed canvas look leaves the title to the HTML view. */
  protected override detailed(): readonly TScenePrimitive[] {
    return this.defaultLook().detailed;
  }

  protected override getSceneOrigin(): TPoint {
    // A prevented block-change leaves the store, the ports and the drawn position where they are.
    const { x, y } = this.connectedState.$state.peek();
    return { x, y };
  }

  protected override getSceneZIndex(): number {
    return blockConstantsOf(this.context.graph).value.zIndex;
  }

  /**
   * Hidden for a reason of its own: by `setVisibility`, or by its group (`setHiddenBlock`). Its delegation is not one:
   * the scene adds it, and a block its group hides stays a hit barrier for its anchors while it is delegated.
   */
  protected override isSceneHidden(): boolean {
    return super.isSceneHidden() || this.blockHidden;
  }

  /** The drag raise is requested in the accepted `block-drag-start` action, batched by DragService. */
  protected raiseOnDragStart(): void {
    this.context.graph.scene.requestRaise(this.getSceneElementId());
  }

  /**
   * An HTML view of this block (graph-react's `GraphBlock`) calls this method once its HTML
   * has mounted, and calls the returned function when it unmounts or its request changes. A hold counts at the detailed
   * level only (`isHeldByHtml()`): there the block and its children are hit, drawn in the scene or not, and while
   * a holding view asks for `canvasVisible: false` the scene draws nothing of the block: its body, parts, anchors and
   * children. Its hit box and tags stay current; its connections stay drawn. On the other levels a hold
   * changes nothing: zooming out of the detailed level draws the block in the frame that hides the HTML.
   * `setRenderDelegated` is the low-level switch on every level.
   * See [HTML handover](../../../../docs/design/scene-decisions.md#html-handover).
   */
  public delegateRender(request: THtmlViewRequest): () => void {
    const held: THtmlViewRequest = { canvasVisible: request.canvasVisible };
    (this.htmlViews ??= []).push(held);
    if (!this.unwatchLevel) {
      let first = true;
      this.unwatchLevel = this.context.graph.scene.$level.subscribe(() => {
        // The first call comes from subscribing: no change.
        if (first) {
          first = false;
          return;
        }
        this.performRender();
      });
    }
    this.performRender();
    let released = false;
    return (): void => {
      if (released) return;
      released = true;
      const views = this.htmlViews;
      const index = views ? views.indexOf(held) : -1;
      // Dropped already: the block's unmount drops every hold.
      if (!views || index < 0) return;
      views.splice(index, 1);
      if (views.length === 0) {
        this.htmlViews = undefined;
        this.unwatchLevel?.();
        this.unwatchLevel = undefined;
      }
      this.performRender();
    };
  }

  /** Whether an HTML view holds this block now: one has mounted (`delegateRender`) and the level is detailed. */
  public isHeldByHtml(): boolean {
    return this.htmlViews !== undefined && this.context.graph.scene.$level.peek() === "detailed";
  }

  /**
   * Whether the scene draws nothing of this block now: after `setRenderDelegated(true)`, or while a holding HTML view
   * asks for `canvasVisible: false` (any such view hides it). Read this, not `hidden`, to know the block is handed
   * over.
   */
  public override isRenderDelegated(): boolean {
    if (super.isRenderDelegated()) return true;
    return this.isHeldByHtml() && (this.htmlViews?.some((view) => !view.canvasVisible) ?? false);
  }

  /**
   * Shown outside the scene, including its children: after
   * `setRenderDelegated(true)`, on every level, or while an HTML view holds it, at the detailed level.
   */
  public override isShownOutsideScene(): boolean {
    return this.isRenderDelegated() || this.isHeldByHtml();
  }

  public updatePosition(x: number, y: number, silent = false): void {
    if (!silent) {
      this.connectedState.updateXY(x, y);
    }
  }

  protected updatePortPositions(): void {
    if (this.blockHidden) {
      return;
    }
    // Update input port position
    const inputPoint = this.getConnectionPoint("in");
    this.getInputPort().setPoint(inputPoint.x, inputPoint.y);

    // Update output port position
    const outputPoint = this.getConnectionPoint("out");
    this.getOutputPort().setPoint(outputPoint.x, outputPoint.y);

    // Update anchor ports positions
    const { x, y, width, height } = this.connectedState;
    let overflow = 0;
    this.connectedState.$anchors.value.forEach((anchor) => {
      const port = this.ensureAnchorPort(anchor.id);
      if (port) {
        const anchorPoint = this.getConnectionAnchorPosition(anchor);
        port.setPoint(anchorPoint.x, anchorPoint.y);
        overflow = Math.max(
          overflow,
          x - anchorPoint.x,
          anchorPoint.x - x - width,
          y - anchorPoint.y,
          anchorPoint.y - y - height
        );
      }
    });
    this.anchorOverflow = overflow;
    const limits = anchorLimitsOf(this.context.graph);
    limits.overflow = Math.max(limits.overflow, overflow);
  }

  public getInputPort(): PortState {
    return this.getPort(createBlockPointPortId(this.model.id, true));
  }

  public getOutputPort(): PortState {
    return this.getPort(createBlockPointPortId(this.model.id, false));
  }

  /** The live child, if this address still belongs to this block and has appeared. */
  public getAnchor(id: TAnchor["id"]): Anchor | undefined {
    const model = this.connectedState;
    if (this[placement].unmounted || this.removedAnchors?.includes(id) || !model.isAttached()) return undefined;
    // Small blocks already have a compact ordered list. Avoid allocating and hashing a composite port ID per read.
    const children = this[placement].owned;
    if (children && children.length <= LINEAR_ANCHOR_LIMIT) {
      for (const child of children) {
        if (child instanceof Anchor && child.model.id === id && child.port.owner === child && child.isBoundTo(model)) {
          return child;
        }
      }
      return undefined;
    }
    const view = this.ports.get(createAnchorPortId(this.props.id, id))?.owner;
    return view instanceof Anchor && view.model.id === id && view.isBoundTo(model) ? view : undefined;
  }

  /** A lookup must never reclaim a port on behalf of a removed owner or model child. */
  public getAnchorPort(anchorId: string): PortState | undefined {
    if (this[placement].unmounted || !this.connectedState.isAttached() || !this.connectedState.getAnchorData(anchorId))
      return undefined;
    return this.ensureAnchorPort(anchorId);
  }
  public requireAnchorPort(anchorId: string): PortState {
    const port = this.getAnchorPort(anchorId);
    if (!port) throw new Error("Missing anchor " + anchorId);
    return port;
  }
  private ensureAnchorPort(anchorId: string): PortState {
    return this.getPort(createAnchorPortId(this.model.id, anchorId));
  }

  /**
   * Check if block can be dragged based on canDrag setting
   */
  public override isDraggable(pointerType?: string): boolean {
    const canDrag = this.context.graph.rootStore.settings.getCanDrag(pointerType);
    return canDrag === ECanDrag.ALL || (canDrag === ECanDrag.ONLY_SELECTED && this.isSelected());
  }

  /**
   * Handle drag start - emit event and initialize drag state
   */
  public override handleDragStart(context: DragContext): void {
    const block = this.connectedState;
    const graph = this.context.graph;
    const start = () => {
      if (context.signal.aborted || !block.isAttached()) return;
      this.lastDragEvent = context.sourceEvent;
      this.startDragCoords = [...context.startCoords, this.model.x, this.model.y];
      this.raiseOnDragStart();
    };
    if (graph[observesEvent]("block-drag-start")) {
      graph.executеDefaultEventAction(
        "block-drag-start",
        { nativeEvent: context.sourceEvent, block: block.asTBlock() },
        start
      );
    } else start();
  }

  public override applyClickDefault(event: GraphClickEvent): boolean {
    this.handleSelectionChange(event.event);
    return true;
  }

  protected handleSelectionChange(event: PointerEvent): void {
    this.connectedState.setSelection(
      !isMetaKeyEvent(event) ? true : !this.isSelected(),
      !isMetaKeyEvent(event) ? ESelectionStrategy.REPLACE : ESelectionStrategy.APPEND
    );
  }

  /**
   * Handle drag update - calculate new position and update block
   */
  public override handleDrag(diff: DragDiff, context: DragContext): void {
    if (!this.startDragCoords?.length) return;

    const block = this.connectedState;
    this.lastDragEvent = context.sourceEvent;

    const [x, y] = this.calcNextDragPosition(context.currentCoords[0], context.currentCoords[1]);

    const graph = this.context.graph;
    const move = () => {
      if (!context.signal.aborted && block.isAttached()) this.applyNextPosition(x, y);
    };
    if (graph[observesEvent]("block-drag")) {
      graph.executеDefaultEventAction(
        "block-drag",
        { nativeEvent: context.sourceEvent, block: block.asTBlock(), x, y },
        move
      );
    } else move();
  }

  /**
   * Handle drag end - finalize drag state
   */
  public override handleDragEnd(context: DragContext): void {
    if (!this.startDragCoords?.length) return;

    const graph = this.context.graph;
    if (graph[observesEvent]("block-drag-end")) {
      graph.emit("block-drag-end", { nativeEvent: context.sourceEvent, block: this.connectedState.asTBlock() });
    }

    this.lastDragEvent = undefined;
    this.startDragCoords = undefined;
    this.updateHitBox(this.model);
  }

  protected calcNextDragPosition(x: number, y: number): [number, number] {
    // Calculate displacement from drag start (consistent with DragDiff API)
    if (!this.startDragCoords) return [x, y];
    const diffX = (x - this.startDragCoords[0]) | 0;
    const diffY = (y - this.startDragCoords[1]) | 0;

    // Apply displacement to initial block position
    let nextX = this.startDragCoords[2] + diffX;
    let nextY = this.startDragCoords[3] + diffY;

    const spanGridSize = this.context.constants.block.SNAPPING_GRID_SIZE;

    if (spanGridSize > 1) {
      nextX = Math.round(nextX / spanGridSize) * spanGridSize;
      nextY = Math.round(nextY / spanGridSize) * spanGridSize;
    }

    return [nextX, nextY];
  }

  protected applyNextPosition(x: number, y: number): void {
    this.updatePosition(x, y);
  }

  public updateHitBox(geometry: TRect, force?: boolean): void {
    if (this.blockHidden) return;
    this.setHitBox(geometry.x, geometry.y, geometry.x + geometry.width, geometry.y + geometry.height, force);
  }

  /* Calculate the position of the anchor based on the absolute position of the block. */
  public getConnectionAnchorPosition(anchor: TAnchor): TPoint {
    const { x, y } = this.getAnchorPosition(anchor);
    return {
      x: x + this.connectedState.x,
      y: y + this.connectedState.y,
    };
  }

  /* Calculate the position of the anchors relative to the block container. */
  protected getAnchorPosition(anchor: TAnchor): TPoint {
    const index = this.connectedState.$anchorIndexs.value?.get(anchor.id) || 0;
    const offset = this.context.constants.block.HEAD_HEIGHT + this.context.constants.block.BODY_PADDING;
    return {
      x: anchor.type === EAnchorType.OUT ? this.connectedState.width : 0,
      y: offset + index * this.context.constants.system.GRID_SIZE * 2,
    };
  }

  public getConnectionPoint(direction: "in" | "out"): TPoint {
    return {
      x: this.connectedState.x + (direction === "out" ? this.connectedState.width : 0),
      y: (this.connectedState.y + this.connectedState.height / 2) | 0,
    };
  }

  /** Choose a class and its typed inputs once. Class metadata also determines creation levels and export reach. */
  protected describeAnchor(_anchor: TAnchor): AnchorDescription {
    return Anchor.create({});
  }
  /** Legacy class-only extension point used by existing custom blocks. */
  protected getAnchorClass(_anchor: TAnchor): TAnchorClass {
    return Anchor;
  }

  /** Additional inputs from the owner. Identity and the port remain model-owned. */
  protected getAnchorProps(_anchor: TAnchor): Partial<TAnchorProps> | undefined {
    return undefined;
  }

  /** Anchor ports stay bound across reordering and same-frame reattachment. */
  public override [identity](descriptor: ChildDescriptor): Component | undefined | null {
    if (!(descriptor instanceof BoundAnchor)) return null;
    const owner = descriptor.port.owner;
    return owner instanceof Anchor && owner.isBoundTo(this.connectedState) ? owner : undefined;
  }

  private anchorDescriptor(anchor: TAnchor, index: number): ChildDescriptor {
    const list = this.resolvedAnchorClasses?.list;
    const klass = list && list.length === this.model.anchors?.length ? list[index] : this.getAnchorClass(anchor);
    const custom =
      this.describeAnchor !== Block.prototype.describeAnchor ? this.anchorInputs?.[index] : this.getAnchorProps(anchor);
    const props: TAnchorProps = { size: klass.SIZE, lineWidth: klass.LINE_WIDTH, zIndex: this.zIndex, ...custom };
    if (anchor.interactive !== undefined) props.interactive = anchor.interactive;
    if (anchor.affectsUsableRect !== undefined) props.affectsUsableRect = anchor.affectsUsableRect;
    const mask = this.anchorLevels?.[index];
    return new BoundAnchor(
      klass,
      props,
      anchor,
      this.ensureAnchorPort(anchor.id),
      this.connectedState,
      mask === undefined ? undefined : levelsOf(mask)
    );
  }

  protected isAnchorsAllowed(): boolean {
    return Boolean(
      Array.isArray(this.model.anchors) && this.model.anchors.length && this.getConfigFlag("useBlocksAnchors")
    );
  }

  /**
   * Additional local children. Anchors with explicit lod mount with their owner, even for an empty list.
   * Other anchors retain the legacy shouldCreateAnchors policy, including temporary export views.
   */
  protected override updateChildren(): readonly ChildDescriptor[] | void {
    return [];
  }
  public override [describeChildren](): readonly ChildDescriptor[] {
    const local = this.updateChildren === Block.prototype.updateChildren ? undefined : this.updateChildren();
    const anchors = this.anchorChildren();
    return local?.length ? local.concat(anchors) : anchors;
  }
  private anchorChildren(): ChildDescriptor[] {
    // An empty list, not undefined: undefined skips the reconcile and would leave anchors mounted.
    if (!this.isAnchorsAllowed()) {
      this.anchorsCreated = false;
      return [];
    }
    const anchors = this.model.anchors ?? [];
    if (this.anchorsCreated || this.anchorLevels?.every((level) => level !== undefined) || this.shouldCreateAnchors()) {
      this.anchorsCreated = true;
    } else if (!this.exportAnchors) {
      // Only explicit LOD children opt into early logical mounting. Keep a live instance
      // when the owner removes its restriction, even outside the camera.
      const children: ChildDescriptor[] = [];
      if (this.anchorLevels || this[placement].owned)
        anchors.forEach((anchor, index) => {
          if (this.anchorLevels?.[index] !== undefined || this.getAnchor(anchor.id)?.[placement].waiting !== undefined)
            children.push(this.anchorDescriptor(anchor, index));
        });
      return children;
    }
    return anchors.map((anchor, index) => this.anchorDescriptor(anchor, index));
  }

  /* Returns rect of block size with padding */
  protected getContentRect(): TRect {
    return {
      x: this.model.x + this.context.constants.text.PADDING,
      y: this.model.y + this.context.constants.text.PADDING,
      height: this.model.height - this.context.constants.text.PADDING * 2,
      width: this.model.width - this.context.constants.text.PADDING * 2,
    };
  }

  public setHiddenBlock(hidden: boolean): void {
    const wasBlockHidden = this.blockHidden;
    this.blockHidden = hidden;
    if (hidden) {
      this.removeHitBox();
    } else {
      const { x, y, width, height } = this.getHitBoxRect();
      this.setHitBox(x, y, x + width, y + height, true);
      if (wasBlockHidden && !this.hidden) {
        // Restore port positions to their correct values now that the block
        // is visible again (delegatePorts() moved them while it was hidden).
        this.updatePortPositions();
      }
    }
    this.performRender();
  }

  /**
   * Whether the block shows as hovered (`hoveredTag`) while `target` is the pointer's target: by default while the
   * target is the block or one of its descendants (its anchors, its children), as CSS `:hover`. Override to
   * decide by target, for example a block that is not hovered over its anchors: `return target === this;`.
   */
  protected isHoveredBy(target: Component | undefined): boolean {
    return isWithinComponent(this, target);
  }

  /** The block's hover: its own `pointerenter`/`pointerleave` and those bubbling up from its descendants. */
  protected override onDispatchedEvent(event: ComponentDispatchEvent): void {
    super.onDispatchedEvent(event);
    if (event.type === "pointerenter" || event.type === "pointerleave") {
      this.setHoveredTag(this.isHoveredBy(pointerTargetAfter(event)));
    }
  }

  private defaultLook(): TDefaultLook {
    const { width, height, name } = this.model;
    const look = this.blockLook;
    const cached = this.defaultLookCache;
    if (cached && cached.width === width && cached.height === height && cached.name === name && cached.look === look) {
      return cached;
    }
    const halo: TScenePrimitive = {
      kind: "rect",
      part: "halo",
      x: -HALO_GAP,
      y: -HALO_GAP,
      width: width + 2 * HALO_GAP,
      height: height + 2 * HALO_GAP,
      radius: HALO_GAP,
    };
    const body: TScenePrimitive = { kind: "rect", part: "body", x: 0, y: 0, width, height };
    const border: TScenePrimitive = {
      kind: "rect",
      part: "border",
      x: 0,
      y: 0,
      width,
      height,
      border: { width: { px: look.borderWidth, minWorld: look.borderWidth, maxWorld: 10 }, align: "inside" },
    };
    const title: TScenePrimitive = {
      kind: "text",
      part: "title",
      text: name,
      family: "sans-serif",
      weight: "bold",
      size: look.fontSize,
      lineHeight: look.fontSize,
      x: look.padding,
      y: look.padding,
      width: Math.max(0, width - 2 * look.padding),
      height: Math.max(0, height - 2 * look.padding),
      align: "center",
      minScale: look.textMinScale,
    };
    const badge: TScenePrimitive = {
      kind: "circle",
      part: "badge",
      cx: width - BADGE_INSET,
      cy: BADGE_INSET,
      r: BADGE_RADIUS,
    };
    const next: TDefaultLook = {
      width,
      height,
      name,
      look,
      full: Object.freeze([halo, body, border, title, badge]),
      detailed: Object.freeze([halo, body, border, badge]),
    };
    this.defaultLookCache = next;
    return next;
  }

  private createViewState(): ReadonlySignal<BlockViewState> {
    let last: BlockViewState | undefined;
    return computed(
      (): BlockViewState => {
        // Per-id rank values, not the rank map's identity: a flush builds a new map whenever anything was dirty.
        const order = this.context.graph.scene.delegatedRanks.rankOf(this.getSceneElementId());
        if (last && last.order === order) return last;
        last = { zIndex: 0, order };
        return last;
      },
      {
        watched: (): void => this.context.graph.scene.delegatedRanks.track(this.getSceneElementId(), true),
        unwatched: (): void => this.context.graph.scene.delegatedRanks.track(this.getSceneElementId(), false),
      }
    );
  }

  public override [releaseModel](): void {
    if (this.connectedState?.getViewComponent() === this) this.connectedState.unsetViewComponent();
    this.unwatchLevel?.();
    this.unwatchLevel = undefined;
    this.htmlViews = undefined;
  }
}
