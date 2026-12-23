import { batch } from "@preact/signals-core";

import { Component, pointerTargetAfter, prepareLevels } from "../../../lib/scene/Component";
import type { ChildInputs, ComponentDispatchEvent, ComponentProps, TLevelOutput } from "../../../lib/scene/Component";
import { GraphComponent } from "../../../lib/scene/GraphComponent";
import { descriptionFor } from "../../../lib/scene/construction";
import { CheckedDescriptor } from "../../../lib/scene/descriptors";
import type { ChildDescriptor } from "../../../lib/scene/descriptors";
import { levelMaskOf } from "../../../lib/scene/levels";
import {
  accept,
  afterPublish,
  arrange,
  attachModel,
  placement,
  readModel,
  releaseModel,
  rollbackMount,
  start,
  unmountHook,
} from "../../../lib/scene/lifecycle";
import type { TScenePrimitive } from "../../../lib/scene/types";
import { DragContext, DragDiff } from "../../../services/drag";
import type { TSceneLevel } from "../../../services/scene/types";
import type { TStyleParts } from "../../../services/styles/types";
import { EAnchorType } from "../../../store/anchor/Anchor";
import { anchorEntityId } from "../../../store/anchor/anchorEntityId";
import type { BlockState, TBlockId } from "../../../store/block/Block";
import { PortState, portChanged } from "../../../store/connection/port/Port";
import type { PortChange } from "../../../store/connection/port/Port";
import { HAS_NODE_ENV } from "../../../utils/development";
import type { TPoint, TRect } from "../../../utils/types/shapes";
import { sameInputs } from "../scene/utils/sceneEquality";

import { checkAnchorLook } from "./utils/anchorWarnings";

export type TAnchorId = string | number;
export type TAnchor = {
  id: string;
  blockId: TBlockId;
  type: EAnchorType | string;
  index?: number;
  interactive?: boolean;
  affectsUsableRect?: boolean;
};

export type TAnchorProps = ComponentProps & { size: number; lineWidth: number; zIndex: number };

/** An author can choose a class with arbitrary required inputs. Only the checked description erases them. */
export type TAnchorClass = (new (...args: never[]) => Anchor) &
  Pick<typeof Anchor, "SIZE" | "LINE_WIDTH" | "LOOK_EXTENT" | "CREATION_LEVELS" | "create">;
export type AnchorDescription = CheckedDescriptor<ComponentProps | undefined, TAnchorClass, never>;

/** Internal model child. Public create() accepts only the extension inputs. */
export class BoundAnchor extends CheckedDescriptor<TAnchorProps, TAnchorClass, never> {
  constructor(
    klass: TAnchorClass,
    props: TAnchorProps,
    public readonly data: TAnchor,
    public readonly port: PortState,
    public readonly block: BlockState,
    lod?: readonly TSceneLevel[]
  ) {
    super(props, { key: data.id, lod }, klass);
  }
}

const MOUNTING = Symbol("mounting");
let lastStockLook: { size: number; lineWidth: number; output: TLevelOutput } | undefined;

const NO_PRIMITIVES: readonly TScenePrimitive[] = Object.freeze([]);

/**
 * An anchor is a retained scene component with a child element in its block, so
 * it draws right above its block, hides and raises with it, and is hit in its block's scene order. The theme's anchor
 * rules colour it, show its ring while it is selected and scale it while it is hovered.
 *
 * Anchors are hit where they are shown (`Component.hitLevels`): stock anchors on the schematic level, where
 * their look draws, and on every level while their block is shown outside the scene (an HTML view); elsewhere the
 * block under them is hit. A class that draws on another level is hit there too. An anchor hidden itself, or of a block
 * hidden for a reason other than delegation (its group's `setHiddenBlock`), takes no hits, as in the DOM
 * (`Component.isHitBarrier`).
 *
 * A block creates its anchor components lazily, once the camera shows it at a level of their class's
 * `CREATION_LEVELS` (schematic and detailed for the stock class; `Block.updateChildren`); until then its anchor ports
 * belong to the block, which positions them, so connections attach to anchors whether or not their components exist.
 * `Block.getAnchorClass` picks the class of each anchor.
 */
export class Anchor<
  T extends Record<string, unknown> = Record<never, never>,
  Local extends Record<string, unknown> = Record<never, never>,
> extends GraphComponent<T & TAnchorProps, Local, import("../../../lib/scene/Component").CanvasContext, TAnchor> {
  public readonly cursor = "pointer";

  /** The entity type of the selection bucket and of tag addresses. */
  public static override entityType = "anchor";

  /**
   * Part names style rules can set for anchors; a type brand only, never set at runtime. A subclass adds parts by
   * redeclaring it with a wider `TStyleParts<...>`.
   */
  public declare readonly __styleParts?: TStyleParts<"anchor" | "border">;

  /** The dot's diameter of this class's anchors in world units, passed as their `size` (hover scales it). */
  public static SIZE = 18;

  /** The line width of this class's anchors, passed as their `lineWidth`; the stock ring is `lineWidth + 3` wide. */
  public static LINE_WIDTH = 2;

  /**
   * The levels on which blocks create anchors of this class lazily, once the camera shows the block there. The stock
   * look draws on the schematic level, and React draws anchors on the detailed one (where they are hit while an HTML
   * view holds the block). A class whose look draws on the minimalistic level declares it here; development builds warn
   * when a created anchor draws on a level this list omits.
   */
  public static CREATION_LEVELS: readonly TSceneLevel[] = ["schematic", "detailed"];

  public static CANVAS_HOVER_FACTOR = 1.8;
  public static DETAILED_HOVER_FACTOR = 1.2;

  /**
   * How far, in world units, the look of an anchor of this class reaches from its point at most: the largest
   * distance of its element's bounds from its origin. `graph.scene.toImage()` searches this far around its rect (and
   * past the anchors' own points) for blocks whose anchor components do not exist yet, and the camera's lazy creation
   * this far around its view (`Block.shouldCreateAnchors`), so a look that reaches farther can be left out of an export
   * of a rect, or of a view, it reaches only with its look. The default is the default look with `SIZE` 18 and
   * `LINE_WIDTH` 2: the dot (radius 9) and its ring (width 5, centred on the dot's edge) reach 11.5.
   *
   * Contract: a subclass, or a class with a larger `SIZE` or `LINE_WIDTH`, whose look reaches farther than the
   * declared extent must declare its own: `public static override LOOK_EXTENT = 40;`. Otherwise an
   * export can miss such anchors of a block near the crop edge (the export finds blocks whose anchors do not exist yet
   * by this extent), and development builds warn, naming the class, once when an anchor's element reaches past it.
   */
  public static LOOK_EXTENT = 11.5;

  /**
   * @internal Whether anchors of a class may draw on a level. False only for the stock `Anchor` class on the
   * minimalistic and detailed levels, where its own look is empty; every subclass counts as possibly drawing there,
   * whatever it overrides (a level method as a prototype method or as an instance property, a `schematic()` that
   * changes the look through other means). An export creates no temporary anchors for a level they draw nothing on
   * (`Block.createExportAnchors`), so a subclass that draws nothing on a level costs the export temporary anchors,
   * never a missing one.
   */
  public static drawsOnLevel(klass: TAnchorClass, level: TSceneLevel): boolean {
    return level === "schematic" || klass !== Anchor;
  }

  /** @internal The levels on which blocks create anchors of a class (`CREATION_LEVELS`), as a level mask. */
  public static creationLevelsOf(klass: TAnchorClass): number {
    return levelMaskOf(klass.CREATION_LEVELS);
  }

  private readonly blockModel: BlockState;
  private readonly address: string;
  private declare retired?: boolean;
  private declare previousMeta?: unknown;
  private declare mountMeta?: unknown;

  public readonly port: PortState;
  private declare nextModel?: TAnchor;
  constructor(props: T, parent?: Component) {
    // The owner adds visual defaults and supplies identity separately from patchable props.
    super(props as T & TAnchorProps, parent);
    const binding = descriptionFor(this);
    if (!(binding instanceof BoundAnchor)) throw new Error("An anchor is described by its block");
    if (this.props.id !== undefined && this.props.id !== binding.data.id)
      throw new Error("Missing anchor " + String(this.props.id) + " in the owner description");
    if (this.props.port !== undefined) throw new Error("Anchor ports are supplied by the owning block");
    this.blockModel = binding.block;
    this.model = binding.data;
    this.port = binding.port;
    this.address = anchorEntityId(this.blockModel.id, this.model.id);
  }
  public override [accept](props: ComponentProps | undefined, description?: ChildDescriptor) {
    if (description instanceof BoundAnchor) this.nextModel = description.data;
    super[accept](props, description);
  }
  public override [readModel]() {
    const next = this.nextModel;
    if (next) this.nextModel = undefined;
    return next ?? this.model;
  }
  public get tags() {
    return this.graph.scene.tags.peekOf("anchor", this.address);
  }
  public override getEntityBinding() {
    return this.isEntityAvailable() ? this.blockModel : undefined;
  }
  public override isEntityAvailable(): boolean {
    return this.isMounted() && !this.retired && this.port.owner === this && this.blockModel.isAttached();
  }
  protected override isSceneHidden(): boolean {
    return this.port.owner !== this || super.isSceneHidden();
  }
  public getEntityId() {
    return this.address;
  }
  public isBoundTo(model: BlockState) {
    return this.blockModel === model && !this.retired;
  }
  public detachBinding(_data: TAnchor) {
    this.retired = true;
    this.blockModel.unbindAnchorView(this.model.id, this);
  }
  public getBlockState() {
    return this.blockModel;
  }
  public getHoverFactor() {
    if (this.context.graph.scene.$level.value === "detailed") {
      return Anchor.DETAILED_HOVER_FACTOR;
    }
    return Anchor.CANVAS_HOVER_FACTOR;
  }

  public override [attachModel]() {
    const { id } = this.model;
    const { port } = this;
    port.setOwner(this);
    this.blockModel.bindAnchorView(id, this);
  }

  /** @internal A port move changes placement only. A custom drawing can read the port's own metadata. */
  public [portChanged](signal: PortState["$state"], change: PortChange): void {
    const port = this.port;
    if (port.$state !== signal || !this.isMounted()) return;
    if (change === "ownership") {
      if (port.owner !== this) {
        this.performRender();
        this.blockModel.unbindAnchorView(this.model.id, this);
        return;
      }
      this.blockModel.bindAnchorView(this.model.id, this);
      change = "meta";
    }
    if (port.owner !== this) return;
    if (change === "state" && port.isDelegated) return;
    if (change === "meta" && this.constructor !== Anchor) this.invalidate();
    else this.performRender();
  }

  public override [start](): void | (() => void) {
    if (!this.onMount) return undefined;
    // Each attempt owns just the edits made by its own hook. A client may edit
    // metadata after rollback while the block and its pending port stay alive.
    this.previousMeta = this.port.meta;
    this.mountMeta = MOUNTING;
    const cleanup = super[start]();
    if (this.mountMeta === MOUNTING) this.mountMeta = this.port.meta;
    return cleanup;
  }
  public override [rollbackMount]() {
    const port = this.port;
    const previous = this.previousMeta;
    this.mountMeta = this.previousMeta = undefined;
    if (port.owner === this && previous !== port.meta) port.restoreMountMeta(previous, port.meta);
  }
  public override [afterPublish]() {
    // An owner handoff can outlive a frame. Drop custom hitBounds as well as the standard box from Fit.
    if (this.port.owner !== this) this.removeHitBox();
    if (HAS_NODE_ENV && process.env.NODE_ENV !== "production") checkAnchorLook(this);
  }
  public override [arrange]() {
    const { size, lineWidth } = this.props;
    const { port } = this;
    const shift = size / 2 + lineWidth;
    if (this[placement].waiting)
      this[placement].overhang = Math.max(0, (this.constructor as typeof Anchor).LOOK_EXTENT - shift);
    const { x, y } = port.getPoint();
    this.setHitBox(x - shift, y - shift, x + shift, y + shift);
  }
  protected override shouldRebuildDrawing(
    prev: ChildInputs<Local, T & TAnchorProps, TAnchor>,
    next: ChildInputs<Local, T & TAnchorProps, TAnchor>
  ): boolean {
    if (this.constructor === Anchor)
      return prev.props.size !== next.props.size || prev.props.lineWidth !== next.props.lineWidth;
    return (
      prev.model.type !== next.model.type ||
      prev.model.index !== next.model.index ||
      !sameInputs(prev.props, next.props) ||
      !sameInputs(prev.state, next.state)
    );
  }

  public override getPorts(): PortState[] {
    return [this.port];
  }

  /**
   * Get the position of the anchor.
   * Returns the position of the anchor in the coordinate system of the graph(ABSOLUTE).
   *
   * Example:
   * ```ts
   * const pos = anchor.getPosition(); // { x: 100, y: 100 }
   * ```
   * port.getPoint is used port.$state.value so you can use this method in signals effect and compute.
   * ```ts
   * computed(() => {
   *   return anchor.getPosition().x + 10; // { x: 110, y: 100 }
   * });
   * ```
   * @returns The position of the anchor in the coordinate system of the graph(ABSOLUTE).
   */
  public getPosition() {
    return this.port.getPoint();
  }

  public toggleSelected() {
    if (this.isEntityAvailable())
      this.blockModel.onAnchorSelected(this.model.id, !this.blockModel.isAnchorSelected(this.model.id));
  }

  /**
   * Dragging an anchor drags its block. Layers that use anchors for other gestures (for example,
   * connection creation) claim the drag when its threshold is reached.
   */
  public override isDraggable(): boolean {
    return true;
  }

  public override handleDragStart(context: DragContext): void {
    this.blockModel.getViewComponent()?.handleDragStart(context);
  }

  public override handleDrag(diff: DragDiff, context: DragContext): void {
    this.blockModel.getViewComponent()?.handleDrag(diff, context);
  }

  public override handleDragEnd(context: DragContext): void {
    this.blockModel.getViewComponent()?.handleDragEnd(context);
  }

  public override handleDragCancel(context: DragContext): void {
    this.blockModel.getViewComponent()?.handleDragCancel(context);
  }

  public override [unmountHook](): void {
    // A hook can unmount its own anchor before arrange. Snapshot its write
    // before user teardown so a later, unrelated metadata edit wins.
    if (this.mountMeta === MOUNTING) this.mountMeta = this.port.meta;
    super[unmountHook]();
  }
  public override [releaseModel]() {
    if (!this.blockModel) return;
    batch(() => {
      const port = this.port;
      if (port.owner === this) {
        if (this.previousMeta !== this.mountMeta) port.restoreMountMeta(this.previousMeta, this.mountMeta);
        // While the anchor still belongs to its block (its components were dropped: `useBlocksAnchors` turned off, or
        // the anchor list changed out of view), the block owns its port again and keeps positioning it, so connections
        // keep this endpoint, as before the component existed. A removed anchor's port waits for an owner. It belongs
        // while its block's store entry has a state of its entity: the bound one, or a new one after a re-add of the
        // block in this frame, whose reconcile dropped this component without rebinding it.
        const block = this.getParent();
        const registered = this.context.graph.rootStore.blocksList
          .getBlockState(this.model.blockId)
          ?.getAnchorData(this.model.id);
        if (registered && block && block.isEntityAvailable()) {
          port.setOwner(block);
          // `useBlocksAnchors` turned off at runtime hides anchor connections (the block does it for the ports it owns).
          if (!this.context.graph.rootStore.settings.getConfigFlag("useBlocksAnchors"))
            port.updatePort({ lookup: true });
        } else this.context.graph.rootStore.connectionsList.releasePort(port.id, this);
      }
      this.blockModel.unbindAnchorView(this.model.id, this);
    });
  }

  /** Hover belongs to the anchor only while the pointer hits the anchor itself, even when interactivity is disabled. */
  protected override onDispatchedEvent(event: ComponentDispatchEvent): void {
    super.onDispatchedEvent(event);
    if (event.type === "pointerenter" || event.type === "pointerleave") {
      this.setHoveredTag(pointerTargetAfter(event) === this);
    }
  }

  public activate(): void {
    this.toggleSelected();
  }
  public override applyClickDefault(): boolean {
    this.activate();
    return true;
  }

  protected override minimalistic(): readonly TScenePrimitive[] {
    return NO_PRIMITIVES;
  }

  /**
   * Today's look: a dot of the `anchor` part and a ring of the `border` part around it. The ring is hidden by the
   * theme and shown by its `selectedTag` rule; the theme colours both, and its `hoveredTag` rule scales both by ×1.8.
   * Users restyle anchors with rules on `Anchor` (a solid dot instead of the ring, another ring colour or width).
   * A prototype method, as every level method of an anchor (see `minimalistic`); a look that reaches farther than
   * `LOOK_EXTENT` from the anchor's point declares its reach there.
   */
  protected override schematic(): readonly TScenePrimitive[] {
    const { size, lineWidth } = this.props;
    const cached = this.lookCache;
    if (cached && cached.size === size && cached.lineWidth === lineWidth) return cached.primitives;
    const r = size / 2;
    const primitives: readonly TScenePrimitive[] = [
      { kind: "circle", part: "anchor", cx: 0, cy: 0, r },
      { kind: "circle", part: "border", cx: 0, cy: 0, r, border: { width: lineWidth + 3 } },
    ];
    this.lookCache = { size, lineWidth, primitives };
    return primitives;
  }

  /** Not drawn at the detailed level, as before. A prototype method, as every level method of an anchor. */
  protected override detailed(): readonly TScenePrimitive[] {
    return NO_PRIMITIVES;
  }

  protected override getSceneOrigin(): TPoint {
    const { x, y } = this.port.$point.value;
    return { x, y };
  }

  /** None: the anchor sets its hit box from its port (`onPositionChanged`), a square of `size / 2 + lineWidth`. */
  protected override getHitRect(): TRect | undefined {
    return undefined;
  }

  /** A single immutable template for the stock dot and ring. Other looks may read arbitrary inputs. */
  protected override [prepareLevels](): TLevelOutput {
    if (
      this.constructor !== Anchor ||
      this.minimalistic !== Anchor.prototype.minimalistic ||
      this.schematic !== Anchor.prototype.schematic ||
      this.detailed !== Anchor.prototype.detailed
    )
      return super[prepareLevels]();
    const { size, lineWidth } = this.props;
    if (lastStockLook && lastStockLook.size === size && lastStockLook.lineWidth === lineWidth) {
      return lastStockLook.output;
    }
    const output = super[prepareLevels]();
    for (const primitive of output.primitives) {
      if (primitive.kind === "circle" && primitive.border) Object.freeze(primitive.border);
      Object.freeze(primitive);
    }
    Object.freeze(output.primitives);
    Object.freeze(output.bounds);
    lastStockLook = { size, lineWidth, output };
    return output;
  }

  private lookCache?: { size: number; lineWidth: number; primitives: readonly TScenePrimitive[] };
}
