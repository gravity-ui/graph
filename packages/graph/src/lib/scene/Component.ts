import { untracked } from "@preact/signals-core";
import type { ReadonlySignal } from "@preact/signals-core";

import type { CursorLayerCursorTypes } from "../../components/canvas/layers/cursorLayer";
import { encodeLevelsWithDiagnostics } from "../../components/canvas/scene/utils/diagnostics";
import { declaredHitMask, encodeLevels } from "../../components/canvas/scene/utils/encodeLevels";
import { sameComponentInputs, samePrimitives } from "../../components/canvas/scene/utils/sceneEquality";
import type {
  EventObserver,
  GraphEventContext,
  GraphEventMap,
  GraphEventOptions,
  GraphHoverEvents,
} from "../../graphEvents";
import type { TTileRect } from "../../lib/culling/TileIndex";
import {
  ALL_LEVELS_MASK,
  intersectLevels,
  isOnLevel,
  levelMaskOf,
  levelMaskOfPrimitives,
  levelsOf,
} from "../../lib/scene/levels";
import type { TSceneElement, TScenePrimitive, TSceneStyle } from "../../lib/scene/types";
import { EMPTY_BOUNDS, elementBounds } from "../../lib/scene/utils/elementBounds";
import { HitBox } from "../../services/HitTest";
import type { HitBoxData } from "../../services/HitTest";
import type { DragContext, DragDiff } from "../../services/drag";
import { GraphEvent } from "../../services/events/GraphEvent";
import { GraphEventListeners } from "../../services/events/GraphEventListeners";
import type { DeliveryOptions } from "../../services/events/GraphEventListeners";
import type { GestureName, GraphClickEvent } from "../../services/input/press";
import type { ComponentRuntime } from "../../services/scene/ComponentRuntime";
import type { TSceneKey } from "../../services/scene/sceneKey";
import type { TSceneElementView, TSceneLevel } from "../../services/scene/types";
import type { TSceneStyles, TStyleTarget } from "../../services/styles/types";
import { entityKey } from "../../services/tags/TagStore";
import { hoveredTag } from "../../services/tags/builtinTags";
import { getEntityAddress } from "../../services/tags/entity";
import type { TTag } from "../../services/tags/types";
import { HAS_NODE_ENV } from "../../utils/development";
import { measureText } from "../../utils/functions/text";
import type { TPoint, TRect } from "../../utils/types/shapes";
import { ScenePlacement } from "../ScenePlacement";

import { constructing } from "./construction";
import type {
  ChildDescriptor,
  ComponentConstructor,
  ComponentDescriptor,
  DescriptorProps,
  FactoryArguments,
} from "./descriptors";
import { CheckedDescriptor } from "./descriptors";
import {
  accept,
  afterPublish,
  arrange,
  attachModel,
  clearHover,
  closeResources,
  commitInputs,
  describeChildren,
  disposed,
  identity,
  mounted,
  notifyUnmount,
  placement,
  prepare,
  presentExport,
  readModel,
  refreshEnvironment,
  releaseDrawing,
  releaseModel,
  rollbackMount,
  start,
  tagsChanged,
  unmountHook,
  update,
} from "./lifecycle";
import type { TWritten } from "./publication";
import { Publication, sceneComponentStats } from "./publication";

export { sceneComponentStats } from "./publication";
export type ComponentProps = Record<string, unknown> & { interactive?: boolean; affectsUsableRect?: boolean };
export type Drawing = readonly TScenePrimitive[];
export type Click = GraphEventContext<"click", Component>;
export type Inputs<P, S> = ChildInputs<S, P>;
export type SceneContext = {
  affectsUsableRect?: boolean;
  layer?: { readonly showsComponents: boolean };
  camera?: { isRectVisible(x: number, y: number, width: number, height: number): boolean };
};
export type TComponentState = Record<string, unknown>;
export type TComponentProps = ComponentProps;
export type TComponentContext = Record<string, unknown>;
export type { CanvasContext } from "./GraphComponent";
export type ChildInputs<S, P, M = unknown> = {
  readonly props: Readonly<P>;
  readonly state: Readonly<S>;
  readonly model: M;
};

const NO_CHILDREN: readonly Component[] = Object.freeze([]);
const EMPTY_STATE = Object.freeze({});
const refs = Symbol("refs");

export type TSceneParent = { readonly elementId: string; readonly order: number };
export const prepareLevels = Symbol("prepareLevels");
export type TLevelOutput = { readonly primitives: readonly TScenePrimitive[]; readonly bounds: TTileRect };
type TScenePlace = { readonly x: number; readonly y: number; readonly zIndex: number };
let anonymousElements = 0;
const EMPTY_LEVELS: TLevelOutput = Object.freeze({
  primitives: Object.freeze([] as TScenePrimitive[]),
  bounds: EMPTY_BOUNDS,
});

function reportHookError(owner: string, hook: string, outcome: string, error: unknown): void {
  console.error(`${owner}: ${hook} threw; ${outcome}`, error);
}

export type TGraphHoverDetail = {
  target: Component;
  relatedTarget: Component | undefined;
  cause: "pointer" | "scene";
  sourceEvent?: PointerEvent;
  pointerPressed: boolean;
};
type HoverEvent = GraphHoverEvents[keyof GraphHoverEvents];
export function pointerTargetAfter(event: HoverEvent): Component | undefined {
  return event.type === "pointerenter" || event.type === "pointerover" ? event.target : event.relatedTarget;
}
export function isWithinComponent(ancestor: Component, target: Component | undefined): boolean {
  for (let node: Component | undefined = target; node; node = node.getParent()) {
    if (node === ancestor) return true;
  }
  return false;
}
type LifecycleName = "graph-component-change" | "graph-component-unmounted";
type LifecycleEvents = { [K in LifecycleName]: GraphEventContext<K, Component> };
export interface ComponentEvents extends GraphHoverEvents, Pick<GraphEventMap, GestureName>, LifecycleEvents {}
type DispatchName = keyof GraphHoverEvents | LifecycleName;
export type ComponentDispatchEvent = ComponentEvents[DispatchName];
type ComponentListener<K extends keyof ComponentEvents> = EventObserver<ComponentEvents[K]>;
function eventParent(node: Component): Component | undefined {
  const parent = node.getParent();
  if (parent) return parent;
  const camera = node.runtime.scene.eventRoot?.();
  return camera === node ? undefined : camera;
}
/** An instance owns its inputs and its behavior. Only the scene runtime drives its lifetime. */
export class Component<
  Props extends ComponentProps = ComponentProps,
  State extends TComponentState = TComponentState,
  Context extends SceneContext = SceneContext,
  Model = unknown,
> {
  public static readonly readsPorts: boolean = false;
  public static entityType?: string;
  public static hitLevels?: readonly TSceneLevel[];
  public static transparentToEvents = false;
  /** Opt in when a tag changes layout, view class or drawing rather than only styles. */
  public static geometryTags?: readonly TTag<unknown>[];
  public static getSceneStyles(): TSceneStyles {
    return [];
  }
  public static create<C extends ComponentConstructor>(this: C, ...args: FactoryArguments<C>): ComponentDescriptor<C> {
    return new CheckedDescriptor(args[0] as DescriptorProps<C>, args[1] ?? {}, this);
  }
  public readonly [placement]: ScenePlacement;
  public get runtime(): ComponentRuntime {
    return this[placement].runtime;
  }
  public context: Context;
  public props: Props;
  public state = EMPTY_STATE as State;
  public declare model: Model;
  private declare nextProps?: Props;
  private declare nextState?: State;
  private declare [refs]?: Record<string, Component | undefined>;
  protected childrenDirty = true;
  private declare dirtyDrawing?: boolean;
  private declare dirtyTags?: boolean;
  private declare localFit?: boolean;
  private declare localInteractive?: boolean;
  private declare box?: HitBox;
  private declare eventListeners?: GraphEventListeners;
  private declare boundListener?: (event: ComponentDispatchEvent) => void;
  public declare cursor?: string;

  private declare visibilityHidden?: boolean;
  private declare renderDelegated?: boolean;
  protected declare hidden?: boolean;

  constructor(props: Props, parent?: Component) {
    const frame = constructing(this, parent);
    const runtime = frame?.runtime ?? parent?.runtime;
    if (!runtime) throw new Error("Mount a root through scene.runtime.mount or describe a child with create()");
    this.context = (parent?.context ?? frame?.context) as Context;
    this.props = props ?? ({} as Props);
    this[placement] = new ScenePlacement(
      runtime,
      parent,
      parent ? parent[placement].depth + 1 : 0,
      (this.constructor as typeof Component).readsPorts || Boolean(parent?.[placement].connection)
    );
    const lod = frame?.descriptor.options.lod;
    if (lod !== undefined) this[placement].lod = levelMaskOf(lod);
    const inherited = parent?.[placement].effectiveLod;
    if (lod !== undefined || inherited !== undefined) {
      this[placement].effectiveLod = this.allowedLevels(inherited);
      this[placement].waiting = true;
    }
  }

  private allowedLevels(inherited: number | undefined): number | undefined {
    const mask = this[placement].lod;
    if (mask === undefined) return inherited;
    return inherited === undefined ? mask : intersectLevels(mask, inherited);
  }
  /** Applied constraint including ancestors, in scene-level order. */
  public get lod(): readonly TSceneLevel[] | undefined {
    const mask = this[placement].effectiveLod;
    return mask === undefined ? undefined : levelsOf(mask);
  }
  /** Logical mounting does not imply eligibility for screen or HTML presentation. */
  public get isPresented(): boolean {
    const slot = this[placement];
    if (!this.isIterated() || slot.waiting || !isOnLevel(slot.effectiveLod, this.runtime.scene.$level.peek()))
      return false;
    for (let node: Component | undefined = this; node; node = node.getParent())
      if (node.isHiddenForOtherReason()) return false;
    return true;
  }

  protected onMount?(): void | (() => void);
  protected didUpdate?(previous: ChildInputs<State, Props, Model>): void;
  protected onClick?(event: Click): void;
  protected onPointerEnter?(event: GraphHoverEvents["pointerenter"]): void;
  protected onPointerLeave?(event: GraphHoverEvents["pointerleave"]): void;
  protected didMount?(): void;
  protected onUnmount?(): void;
  protected onPrepared?(): void;
  protected updateChildren?(): readonly ChildDescriptor[] | void;
  protected shouldUpdateChildren?(
    prev: ChildInputs<State, Props, Model>,
    next: ChildInputs<State, Props, Model>
  ): boolean;
  protected layout?(prev: ChildInputs<State, Props, Model>, next: ChildInputs<State, Props, Model>): void;
  protected shouldRebuildDrawing?(
    prev: ChildInputs<State, Props, Model>,
    next: ChildInputs<State, Props, Model>
  ): boolean;
  protected buildDrawing?(): readonly TScenePrimitive[];
  protected hitBounds?(): TRect | undefined;
  protected minimalistic?(): readonly TScenePrimitive[];
  protected schematic?(): readonly TScenePrimitive[];
  protected detailed?(): readonly TScenePrimitive[];
  protected onSceneStyleChange?(style: TSceneStyle): void;

  public get $(): Record<string, Component | undefined> {
    return (this[refs] ??= Object.create(null));
  }
  public get zIndex(): number {
    return this[placement].zIndex;
  }
  public set zIndex(z: number) {
    this[placement].zIndex = z;
    this.performRender();
  }
  public get renderOrder() {
    return this[placement].renderOrder;
  }
  public getParent(): Component | undefined {
    return this[placement].parent;
  }
  public getChild(key: string | number): Component | undefined {
    const id = String(key);

    for (const child of this.getChildComponents()) {
      const slot = child[placement];
      if (slot.key !== id || slot.unmounted) continue;
      if (!slot.model) return child;
    }
    return undefined;
  }
  public getChildComponents(): readonly Component[] {
    return this[placement].owned ?? NO_CHILDREN;
  }
  public isMounted(): boolean {
    return Boolean(this[placement].began && !this[placement].unmounted);
  }
  public isIterated(): boolean {
    return this.isMounted() && this.context.layer?.showsComponents !== false;
  }
  public isInViewport(): boolean {
    const viewport = this.runtime.viewport();
    return (
      this.isIterated() &&
      (viewport ? this[placement].visible(viewport) : this.context.camera?.isRectVisible(...this.getHitBox()) ?? true)
    );
  }
  /** World bounds known before drawing. Set these in layout for a decoration
   * extending outside its owner. Interactive children can instead supply hitBounds. */
  protected setCullingBounds(x: number, y: number, x2: number, y2: number) {
    this[placement].setBounds(x, y, x2, y2);
  }
  public performRender(): void {
    this.runtime.enqueue(this);
  }
  public getState() {
    return this.nextState ?? this.state;
  }
  public setProps(updater: (previous: Readonly<Props>) => Partial<Props>): void;
  public setProps<K extends keyof Props>(patch: Pick<Props, K>): void;
  public setProps<K extends keyof Props>(
    patch: Pick<Props, K> | ((previous: Readonly<Props>) => Partial<Props>)
  ): void {
    if (this[placement].unmounted) return;
    if (this.runtime.inCallback) {
      this.runtime.defer(this, () => (typeof patch === "function" ? this.setProps(patch) : this.setProps<K>(patch)));
      return;
    }
    const prev = this.nextProps ?? this.props;
    const value = typeof patch === "function" ? patch(prev) : patch;
    this.nextProps = Object.assign({}, prev, value);
    this.performRender();
  }
  /** A persistent layer view may be rebound to a different model. Discard its pending state too. */
  protected replaceLocalState(next: State): void {
    this.nextState = next;
    this.performRender();
  }
  protected setState(updater: (previous: Readonly<State>) => Partial<State>): void;
  protected setState<K extends keyof State>(patch: Pick<State, K>): void;
  protected setState<K extends keyof State>(
    patch: Pick<State, K> | ((previous: Readonly<State>) => Partial<State>)
  ): void {
    if (this[placement].unmounted) return;
    if (this.runtime.inCallback) {
      this.runtime.defer(this, () => (typeof patch === "function" ? this.setState(patch) : this.setState<K>(patch)));
      return;
    }
    const prev = this.getState();
    const value = typeof patch === "function" ? patch(prev) : patch;
    this.nextState = Object.assign({}, prev, value);
    this.performRender();
  }
  public [accept](props: ComponentProps | undefined, description?: ChildDescriptor): void {
    if (this[placement].unmounted) return;
    if (description && (description.options.lod !== undefined || this[placement].lod !== undefined)) {
      const mask = description.options.lod === undefined ? undefined : levelMaskOf(description.options.lod);
      if (mask !== this[placement].lod) {
        this[placement].lod = mask;
        this.performRender();
      }
    }
    const inputs = (props ?? {}) as Props;
    if (
      !this[placement].parent &&
      !this.nextProps &&
      sameComponentInputs(this.props, inputs) &&
      !this.hasDispatchObserver("graph-component-change")
    )
      return;
    this.nextProps = inputs;
    this.performRender();
  }
  public [identity](_descriptor: ChildDescriptor): Component | undefined | null {
    return null;
  }
  public [afterPublish]?(): void;
  public validateProps?(_props: Readonly<Props>): void;
  public [readModel]?(): Model;
  public [attachModel]?(): void;
  public [arrange]?(previous: ChildInputs<State, Props, Model>, changed: boolean, tags: boolean): void;
  public [releaseModel]?(): void;
  public [rollbackMount]?(): void;

  /** Owner descriptions replace props. User patches are partial. Neither leaks into the previous inputs. */
  public [commitInputs](): boolean {
    const model = this[readModel]?.() ?? this.model;
    const changed = Boolean(this.nextProps || this.nextState || model !== this.model);
    if (this.nextProps) {
      this.props = this.nextProps;
      this.nextProps = undefined;
    }
    if (this.nextState) {
      this.state = this.nextState;
      this.nextState = undefined;
    }
    if (model !== this.model) this.model = model;
    return changed;
  }
  public [start](): void | (() => void) {
    if (!this.onMount) return undefined;
    const props = this.nextProps,
      state = this.nextState;
    try {
      return this.onMount();
    } catch (error) {
      this.nextProps = props;
      this.nextState = state;
      throw error;
    }
  }
  public [tagsChanged](): void {
    this.dirtyTags = true;
    this.performRender();
  }
  public [update](previous: ChildInputs<State, Props, Model>): void {
    this.didUpdate?.(previous);
  }
  public [closeResources]?(): void;
  public [refreshEnvironment](_previous: SceneContext): void {
    this.invalidateTextMeasures();
  }
  protected registerCleanup(stop: () => void): void {
    this[placement].register(stop);
  }
  public [mounted](invoke: boolean): boolean {
    if (invoke) this.didMount?.();
    return Boolean(this.didMount);
  }
  public [describeChildren](): readonly ChildDescriptor[] | void {
    return this.updateChildren?.();
  }
  public [prepare](prev: ChildInputs<State, Props, Model>, first: boolean, changed: boolean): void {
    const slot = this[placement];
    const tags = Boolean(this.dirtyTags);
    if (tags) this.dirtyTags = false;
    const next = { props: this.props, state: this.state, model: this.model };
    if (!first && prev.props.affectsUsableRect !== this.props.affectsUsableRect) this.refreshFit();
    else if (this.box && this.box.affectsUsableRect !== this.affectsUsableRect)
      this.box.setAffectsUsableRect(this.affectsUsableRect);
    this.layout?.(prev, next);
    if (slot.unmounted) return;
    this[arrange]?.(prev, changed, tags);
    if (slot.unmounted) return;
    const pending = slot.waiting;
    const initial = this.preparePresentation(first);
    if (slot.unmounted) return;
    const levels = !slot.waiting && this.hasSceneOutput();
    if (levels) this.publishDrawing(prev, next, initial, changed, tags);
    else if (!slot.waiting && slot.owned && this.usesSceneLevels()) {
      if (this.writer || (pending && slot.owned.length > 1)) this.publish(false);
      this.rewriteChildren();
    }
    if (slot.unmounted) return;
    if (!pending && this.hitBounds) this.publishBounds(this.hitBounds());
    if (slot.unmounted) return;
    if (
      this.updateChildren &&
      (this.childrenDirty || tags || (changed && (this.shouldUpdateChildren?.(prev, next) ?? true)))
    )
      this.prepareChildren(levels);
    if (slot.unmounted) return;
    this[afterPublish]?.();
    if (!slot.unmounted) this.onPrepared?.();
    if (changed && !first && !slot.unmounted) this.completeChange(prev);
  }
  /** Return whether publication needs a fresh drawing. Layout and logical commits never depend on the camera. */
  private preparePresentation(first: boolean): boolean {
    const slot = this[placement];
    const inherited = slot.parent?.[placement].effectiveLod;
    if (slot.lod === undefined && slot.effectiveLod === undefined && inherited === undefined) return first;
    const mask = this.allowedLevels(inherited);
    if (mask !== slot.effectiveLod) {
      slot.effectiveLod = mask;
      this.runtime.presentation.invalidateTargets();
      if (slot.owned) this.rewriteChildren();
    }
    if (!slot.waiting) return first;
    // The owner can move while waiting. A protruding child has its own bounds
    // and may already intersect the camera outside the owner's rectangle.
    if (slot.owned) this.rewriteChildren();
    if (this.hitBounds) this.publishBounds(this.hitBounds());
    if (slot.unmounted) return false;
    const views = this.runtime.presentation;
    if (mask === undefined) views.changed(this);
    else if (!views.ready(this, this.runtime.scene.$level.peek())) return false;
    slot.waiting = false;
    views.invalidateTargets();
    if (slot.pendingBox) {
      slot.pendingBox = false;
      this.setHitBox(slot.boundsMinX, slot.boundsMinY, slot.boundsMaxX, slot.boundsMaxY);
    }
    return true;
  }

  private hasSceneOutput(): boolean {
    return (
      this.usesSceneLevels() &&
      Boolean(
        this.buildDrawing ||
          this.schematic ||
          this.minimalistic ||
          this.detailed ||
          this.createSceneElementId !== Component.prototype.createSceneElementId ||
          this.getHitRect !== Component.prototype.getHitRect
      )
    );
  }
  private publishDrawing(
    prev: ChildInputs<State, Props, Model>,
    next: ChildInputs<State, Props, Model>,
    first: boolean,
    changed: boolean,
    tags: boolean
  ): void {
    const dirty =
      first ||
      tags ||
      this.dirtyDrawing ||
      (changed &&
        (this.shouldRebuildDrawing?.(prev, next) ??
          (!sameComponentInputs(prev.props, this.props) ||
            !sameComponentInputs(prev.state, this.state) ||
            prev.model !== this.model)));
    if (this.dirtyDrawing) this.dirtyDrawing = false;
    if (!this[placement].unmounted) this.publish(Boolean(dirty));
  }
  private publishBounds(rect: TRect | undefined): void {
    if (this[placement].unmounted) return;
    if (!rect) {
      if (this.box || this[placement].pendingBox) this.removeHitBox();
      return;
    }
    const { x, y } = this.position();
    if (!this[placement].unmounted)
      this.setHitBox(x + rect.x, y + rect.y, x + rect.x + rect.width, y + rect.y + rect.height);
  }
  private prepareChildren(levels: boolean): void {
    const slot = this[placement];
    if (slot.unmounted) return;
    this.childrenDirty = false;
    try {
      const children = this[describeChildren]();
      if (children && !slot.unmounted) {
        this.runtime.reconcile(this, children);
        // Siblings need a shared ordering scope, even under a layout-only owner.
        // A single child can inherit the nearest such scope without a store record.
        if (
          !slot.waiting &&
          !levels &&
          !this.writer &&
          !slot.unmounted &&
          children.length > 1 &&
          this.usesSceneLevels()
        )
          this.publish(false);
      }
    } catch (error) {
      this.childrenDirty = true;
      throw error;
    }
  }
  private completeChange(prev: ChildInputs<State, Props, Model>): void {
    if (this.didUpdate) this.runtime.afterChildren(this, prev);
    if (this.hasDispatchObserver("graph-component-change")) {
      this.runtime.publish(this, () =>
        this.dispatchEvent(GraphEvent.create("graph-component-change", this, {}, false))
      );
    }
  }
  public [unmountHook](): void {
    this.onUnmount?.();
  }
  public [notifyUnmount](): void {
    if (this.hasDispatchObserver("graph-component-unmounted")) {
      this.runtime.notify(() => this.dispatchEvent(GraphEvent.create("graph-component-unmounted", this, {}, false)));
    }
  }
  public [disposed](): void {
    this.eventListeners?.clear();
    this.eventListeners = undefined;
    this.nextState = undefined;
    this.nextProps = undefined;
    this[refs] = undefined;
    this.writer = undefined;
    this.lastLevels = undefined;
  }
  public get evented() {
    return true;
  }
  public isInteractive() {
    return this.props.interactive ?? this.localInteractive ?? true;
  }
  public setInteractive(value: boolean) {
    this.localInteractive = value;
    if (this.props.interactive !== undefined) this.setProps({ interactive: value });
    else this.performRender();
  }
  public get affectsUsableRect(): boolean {
    return (
      this.props.affectsUsableRect ??
      this.localFit ??
      this.getParent()?.affectsUsableRect ??
      this.context.affectsUsableRect ??
      true
    );
  }
  protected setAffectsUsableRect(value: boolean) {
    this.localFit = value;
    if (this.props.affectsUsableRect !== undefined) this.setProps({ affectsUsableRect: value });
    else this.refreshFit();
  }

  private refreshFit(): void {
    if (this.box && this.box.affectsUsableRect !== this.affectsUsableRect)
      this.box.setAffectsUsableRect(this.affectsUsableRect);
    for (const child of this.getChildComponents()) {
      if (child.props.affectsUsableRect === undefined && child.localFit === undefined) child.refreshFit();
    }
  }
  public get hitBox(): HitBox {
    if (!this.box) {
      this.box = new HitBox(this, this.runtime.scene.hitTest);
      this.box.affectsUsableRect = this.affectsUsableRect;
      if (this[placement].unmounted) this.box.destroy();
    }
    return this.box;
  }
  public getEntityId(): number | string {
    throw new Error("Provide an entity id for a tagged component");
  }
  public isTransparentToEvents(): boolean {
    return (this.constructor as typeof Component).transparentToEvents;
  }

  protected handleEvent(_event: ComponentDispatchEvent): void {}
  protected onDispatchedEvent(_event: ComponentDispatchEvent): void {}
  public applyClickDefault(_event: GraphClickEvent): boolean {
    return false;
  }
  protected hasDispatchObserver(type: DispatchName): boolean {
    for (let node: Component | undefined = this; node; node = eventParent(node)) {
      if (node.eventListeners?.has(type)) return true;
    }
    return false;
  }
  public dispatchEvent(event: ComponentDispatchEvent): boolean {
    for (let node: Component | undefined = this; node; node = eventParent(node)) {
      const target: Component = node;
      if (target.onDispatchedEvent !== Component.prototype.onDispatchedEvent) {
        GraphEvent.withTarget(event, target, () => target.onDispatchedEvent(event));
        if (event.propagationStopped) return false;
      }
      if (target.isInteractive() || event.type === "graph-component-unmounted") {
        if (event.type === "pointerenter" && target.onPointerEnter && target.isMounted())
          GraphEvent.withTarget(event, target, () => target.onPointerEnter?.(event));
        else if (event.type === "pointerleave" && target.onPointerLeave && target.isMounted())
          GraphEvent.withTarget(event, target, () => target.onPointerLeave?.(event));
        if (event.propagationStopped) return false;
        target.eventListeners?.deliver(event, "normal", {
          rethrow: event.type === "graph-component-unmounted" || event.type === "graph-component-change",
        });
        if (event.propagationStopped) return false;
      }
    }
    return true;
  }
  public on<K extends keyof ComponentEvents>(
    type: K,
    listener: ComponentListener<NoInfer<K>>,
    options?: GraphEventOptions & { capture?: false; afterDispatch?: false }
  ): () => void {
    if (typeof options === "boolean" ? options : options?.capture)
      throw new TypeError("Only graph.on supports capture");
    if (options?.afterDispatch) throw new TypeError("Only graph.on supports afterDispatch");
    const stop = (this.eventListeners ??= new GraphEventListeners(this)).listen(type, listener, options);
    if (this[placement].began === false) (this[placement].rollbackListeners ??= []).push(stop);
    return stop;
  }
  private get receiver() {
    return (this.boundListener ??= this.handleEvent.bind(this));
  }
  public listenEvents<K extends DispatchName>(events: K[], listener: ComponentListener<NoInfer<K>>): Array<() => void>;
  public listenEvents(events: DispatchName[], listener?: Component): Array<() => void>;
  public listenEvents<K extends DispatchName>(
    events: K[],
    listener: ComponentListener<NoInfer<K>> | Component = this
  ): Array<() => void> {
    const observer = listener instanceof Component ? listener.receiver : listener;
    return events.map((type) => this.on(type, observer));
  }
  public addEventListener<K extends DispatchName>(type: K, listener: ComponentListener<NoInfer<K>>): () => void;
  public addEventListener(type: DispatchName, listener: Component): () => void;
  public addEventListener<K extends DispatchName>(
    type: K,
    listener: ComponentListener<NoInfer<K>> | Component
  ): () => void {
    return this.on(type, listener instanceof Component ? listener.receiver : listener);
  }
  public removeEventListener<K extends DispatchName>(type: K, listener: ComponentListener<NoInfer<K>>): void;
  public removeEventListener(type: DispatchName, listener: Component): void;
  public removeEventListener<K extends DispatchName>(type: K, listener: ComponentListener<NoInfer<K>> | Component) {
    this.eventListeners?.remove(type, listener instanceof Component ? listener.receiver : listener);
  }
  public deliverGesture(event: GraphEventContext<string>, options?: DeliveryOptions): void {
    if (!this.isInteractive()) return;
    if (event.type === "click" && this.onClick && this.isMounted() && event.target instanceof Component) {
      // Component delivery narrows the graph-wide click target to the picked component.
      GraphEvent.withTarget(event, this, () => this.onClick?.(event as Click));
    }
    this.eventListeners?.deliver(event, "normal", options);
  }
  public isDraggable(_pointerType?: string): boolean {
    return false;
  }

  public handleDragStart(_context: DragContext): void {}

  public handleDrag(_diff: DragDiff, _context: DragContext): void {}

  public handleDragEnd(_context: DragContext): void {}
  public handleDragCancel(context: DragContext): void {
    this.handleDragEnd(context);
  }
  public onChange(cb: (v: this) => void) {
    return this.addEventListener("graph-component-change", () => {
      cb(this);
    });
  }
  protected onDrag({
    onDragStart,
    onDragUpdate,
    onDrop,
    onDragCancel = onDrop,
    isDraggable,
    autopanning,
    dragCursor,
  }: {
    onDragStart?: (_event: PointerEvent) => void | boolean;
    onDragUpdate?: (
      diff: {
        startCoords: [number, number];
        prevCoords: [number, number];
        currentCoords: [number, number];
        diffX: number;
        diffY: number;
        deltaX: number;
        deltaY: number;
      },
      _event: PointerEvent
    ) => void;
    onDrop?: (_event: PointerEvent) => void;
    onDragCancel?: (_event: PointerEvent) => void;
    isDraggable?: (event: PointerEvent) => boolean;
    autopanning?: boolean;
    dragCursor?: CursorLayerCursorTypes;
  }) {
    return this.on("dragstart", (event) => {
      if (!isDraggable?.(event.pressEvent)) return;
      let startCoords: [number, number] | undefined;
      let prevCoords: [number, number] | undefined;
      event.claim({
        owner: this.constructor.name,
        claimant: this,
        component: this,
        autopanning: autopanning ?? true,
        cursor: dragCursor ?? "grabbing",
        start: (move, coords) => {
          if (onDragStart?.(move) === false) return;
          startCoords = prevCoords = coords;
        },
        move: (move, currentCoords) => {
          if (!startCoords || !prevCoords) return;
          const diffX = currentCoords[0] - startCoords[0];
          const diffY = currentCoords[1] - startCoords[1];
          const deltaX = currentCoords[0] - prevCoords[0];
          const deltaY = currentCoords[1] - prevCoords[1];
          onDragUpdate?.({ startCoords, prevCoords, currentCoords, diffX, diffY, deltaX, deltaY }, move);
          prevCoords = currentCoords;
        },
        end: onDrop,
        cancel: onDragCancel,
      });
    });
  }
  public getEntityBinding(): { isAttached(): boolean } | undefined {
    return undefined;
  }
  public isEntityAvailable(): boolean {
    return !this[placement].unmounted && (this.getEntityBinding()?.isAttached() ?? true);
  }
  protected subscribeSignal<T>(signal: ReadonlySignal<T>, cb: (v: T) => void) {
    this.registerCleanup(signal.subscribe(cb));
  }

  public onUnmounted(cb: () => void): () => void {
    return this.addEventListener("graph-component-unmounted", (event) => {
      if (event.target !== this) return;
      cb();
    });
  }

  private declare hitBoxRemoved?: boolean;
  private declare hitBoxSuppressed?: boolean;
  private declare suppressedHitBox?: readonly [number, number, number, number] | null;
  public setHitBox(minX: number, minY: number, maxX: number, maxY: number, force?: boolean): void {
    if (this[placement].waiting) {
      this.setCullingBounds(minX, minY, maxX, maxY);
      this[placement].pendingBox = true;
      return;
    }
    if (this.hitBoxSuppressed) {
      this.suppressedHitBox = [minX, minY, maxX, maxY];
      if (!this.hitBox.destroyed) this.setCullingBounds(minX, minY, maxX, maxY);
      return;
    }
    this.hitBox.update(minX, minY, maxX, maxY, force || this.hitBoxRemoved);
    this.hitBoxRemoved = false;
    if (!this.hitBox.destroyed) this.setCullingBounds(minX, minY, maxX, maxY);
  }
  protected isRenderAllowed(): boolean {
    return !this.hidden;
  }

  protected isVisible(): boolean {
    return this.isRenderAllowed() && this.isInViewport();
  }
  protected getHitBoxRect(): TRect {
    const [x, y, width, height] = this.getHitBox();
    return { x, y, width, height };
  }

  protected setVisibility(visible: boolean, { removeHitbox }: { removeHitbox: boolean }): void {
    const hidden = !visible;
    if (this.visibilityHidden === hidden) return;
    this.visibilityHidden = hidden;
    if (hidden && removeHitbox) {
      this.removeHitBox();
      this.hitBoxSuppressed = true;
      this.suppressedHitBox = undefined;
    } else if (!hidden && this.hitBoxSuppressed) {
      this.restoreHitBox(removeHitbox);
    }
    this.applyHidden();
  }
  protected hiddenChanged(_hidden: boolean): void {}
  private applyHidden(): void {
    const hidden = Boolean(this.visibilityHidden || this.renderDelegated);
    if (hidden !== this.hidden) {
      this.hidden = hidden;

      this.hiddenChanged(hidden);
    }
    this.performRender();
  }

  private restoreHitBox(removeHitbox: boolean): void {
    const box = this.suppressedHitBox;
    this.hitBoxSuppressed = false;
    this.suppressedHitBox = undefined;
    if (box === null) return;
    if (box) {
      this.setHitBox(box[0], box[1], box[2], box[3], true);
    } else if (removeHitbox) {
      const { x, y, width, height } = this.getHitBoxRect();
      this.setHitBox(x, y, x + width, y + height, true);
    }
  }

  public setRenderDelegated(delegated: boolean): void {
    if (this.renderDelegated === delegated) return;
    this.renderDelegated = delegated;
    this.applyHidden();
  }
  public isRenderDelegated(): boolean {
    return Boolean(this.renderDelegated);
  }
  public getHitBox() {
    return this.hitBox.getRect();
  }
  public removeHitBox(): void {
    if (this[placement].waiting) {
      this[placement].pendingBox = false;
      this.setCullingBounds(NaN, NaN, NaN, NaN);
      return;
    }
    if (this.hitBoxSuppressed) {
      this.suppressedHitBox = null;
      return;
    }
    this.hitBox.remove();
    this.hitBoxRemoved = true;
  }

  protected setHoveredTag(hovered: boolean): void {
    const address = getEntityAddress(this);
    if (!address) return;
    const { tags } = this.runtime.scene;
    if (tags.peekOf(address.type, address.id).has(hoveredTag) === hovered) return;
    if (hovered) tags.add(hoveredTag, { [address.type]: [address.id] });
    else tags.delete(hoveredTag, { [address.type]: [address.id] });
  }
  public [clearHover](): void {
    this.setHoveredTag(false);
  }
  public [releaseDrawing](): void {
    this.writer?.dispose();
    if (this.measuresText) this.runtime.scene.untrackTextMeasure?.(this);
  }
  public destroyHitBox() {
    this.box?.destroy();
  }
  protected usesSceneLevels(): boolean {
    return true;
  }
  protected position(): TPoint {
    return this.getSceneOrigin();
  }
  private declare lastLevels?: TLevelOutput;
  private declare writer?: Publication;
  private declare elementId?: string;
  private declare measuresText?: boolean;

  private declare hitMask?: number;
  private get written() {
    return this.writer?.element;
  }
  protected invalidate() {
    this.dirtyDrawing = true;
    this.performRender();
  }
  protected measureText(text: string, font: string): number {
    if (!this.measuresText) {
      this.measuresText = true;
      this.runtime.scene.trackTextMeasure?.(this);
    }
    return measureText(text, font);
  }
  protected listenClick(listener: (this: this, event: GraphClickEvent) => void): void {
    this.on("click", (event) => {
      event.stopPropagation();
      listener.call(this, event);
    });
  }
  protected onHover(listener?: (this: this, hovered: boolean) => void): void {
    this.listenEvents(["pointerenter", "pointerleave"], (event) => {
      if (event.target !== this) return;
      const hovered = event.type === "pointerenter";
      this.setHoveredTag(hovered);
      listener?.call(this, hovered);
    });
  }
  public invalidateTextMeasures(): void {
    this.invalidate();
  }

  protected getSceneOrigin(): TPoint {
    const parent = this.getParent();
    return parent?.usesSceneLevels() ? parent.readSceneOrigin() : { x: 0, y: 0 };
  }
  protected getSceneZIndex(): number {
    return this.zIndex;
  }

  protected getSceneParent(): TSceneParent | undefined {
    let parent = this.getParent();
    let order = this.renderOrder;
    while (parent && !parent.getSceneElementView()) {
      order = parent.renderOrder;
      parent = parent.getParent();
    }
    if (!parent) return undefined;
    return { elementId: parent.getSceneElementId(), order };
  }

  protected getHitRect(bounds: TTileRect | undefined): TRect | undefined {
    if (!bounds || !this.getParent()) return undefined;
    return { x: bounds.minX, y: bounds.minY, width: bounds.maxX - bounds.minX, height: bounds.maxY - bounds.minY };
  }
  protected invalidateChildren(): void {
    for (const child of this.getChildComponents()) {
      child.invalidate();
    }
  }

  protected isSceneHidden(): boolean {
    return Boolean(this.visibilityHidden);
  }
  public isHiddenForOtherReason(): boolean {
    return this.isSceneHidden();
  }
  protected getStyleTarget(): TStyleTarget {
    return this.constructor as TStyleTarget;
  }
  protected getSceneEntityType(): string | undefined {
    return (this.constructor as typeof Component).entityType;
  }
  protected createSceneElementId(): string {
    const type = this.getSceneEntityType();
    return type === undefined ? `scene\u0000${++anonymousElements}` : entityKey(type, this.getEntityId());
  }
  public getSceneElementId(): string {
    this.elementId ??= this.createSceneElementId();
    return this.elementId;
  }
  public getSceneKey(): TSceneKey | undefined {
    return this.writer?.key;
  }
  public getSceneElementView(): TSceneElementView<HTMLImageElement> | undefined {
    return this.writer?.isCurrent() ? this.writer.element : undefined;
  }

  public readSceneOrigin(): TPoint {
    return this.position();
  }
  public isRendered(): boolean {
    const element = this.getSceneElementView();
    return (
      this.isPresented &&
      element !== undefined &&
      !this.runtime.scene.store.isDrawnHidden(element as TSceneElement) &&
      this.isInViewport()
    );
  }
  public isHitOnLevel(level: TSceneLevel): boolean {
    if (this[placement].waiting || !isOnLevel(this[placement].effectiveLod, level)) return false;
    const declared = declaredHitMask(this.constructor as typeof Component);
    if (this.hitMask === undefined)
      return (
        (!this.hitBounds || this.hitShowing() !== "hidden") && (declared === undefined || isOnLevel(declared, level))
      );

    if (declared !== undefined && !isOnLevel(declared, level)) return false;
    // HTML can draw a stock anchor on a level with no canvas primitives.
    // The eligibility check above still restricts the delegated target.
    if (declared === undefined && !this.hitBounds && this.hitMask === 0 && !this.lastLevels?.primitives.length)
      return false;
    const showing = this.hitShowing();
    if (showing === "hidden") return false;
    const shownOutside = showing === "outside";
    if (declared === undefined && !this.hitBounds && !shownOutside && !isOnLevel(this.hitMask, level)) return false;
    return shownOutside || !this.isChildDrawnHidden();
  }

  public onHitBox(_data: HitBoxData): boolean {
    return this.isIterated() && this.isHitOnLevel(this.runtime.scene.$level.peek());
  }
  private publish(dirty: boolean): void {
    const place = this.readScenePlace();
    const levels = dirty ? untracked(() => this.runLevels()) : this.lastLevels ?? EMPTY_LEVELS;
    if (!this[placement].unmounted) this.syncSceneElement(place, this.limitLevels(levels));
  }

  // Only a published view that actually splits a primitive across levels needs this cache.
  private declare filtered?: { mask: number; source: TLevelOutput; result: TLevelOutput };

  /** Keep the raw output for widening and equality. Reuse unchanged masks and immutable primitives. */
  private limitLevels(levels: TLevelOutput): TLevelOutput {
    const mask = this[placement].effectiveLod;
    const previous = this.filtered;
    if (previous) {
      if (
        previous.mask === mask &&
        (previous.source === levels || samePrimitives(previous.source.primitives, levels.primitives))
      )
        return previous.result;
      this.filtered = undefined;
    }
    if (mask === undefined || mask === ALL_LEVELS_MASK) return levels;
    const source = levels.primitives;
    let next: TScenePrimitive[] | undefined;
    for (let i = 0; i < source.length; i++) {
      const p = source[i];
      const bits = p.levelMask ?? ALL_LEVELS_MASK;
      const allowed = intersectLevels(bits, mask);
      if (allowed === bits) next?.push(p);
      else {
        next ??= source.slice(0, i);
        if (allowed) next.push({ ...p, levelMask: allowed });
      }
    }
    if (!next) return levels;
    const result = next.length ? { primitives: next, bounds: elementBounds(next) } : EMPTY_LEVELS;
    this.filtered = { mask, source: levels, result };
    return result;
  }

  public [presentExport](undo: (() => void)[]): void {
    const slot = this[placement];
    if (!slot.waiting || this.writer) return;
    const drawing = this.hasSceneOutput();
    if (!drawing && (!slot.owned || slot.owned.length < 2 || !this.usesSceneLevels())) return;
    const measured = this.measuresText,
      previous = this.lastLevels;
    undo.push(() => {
      try {
        this.writer?.dispose();
      } finally {
        this.writer = undefined;
        this.hitMask = undefined;
        this.lastLevels = previous;
        this.filtered = undefined;
        if (!measured && this.measuresText) {
          this.measuresText = false;
          this.runtime.scene.untrackTextMeasure?.(this);
        }
      }
    });
    this.publish(drawing);
  }
  public isShownOutsideScene(): boolean {
    return this.isRenderDelegated();
  }

  protected isHitBarrier(): boolean {
    return this.isHiddenForOtherReason();
  }
  private isWrittenHidden(): boolean {
    if (this.isRenderDelegated() || this.isSceneHidden()) return true;
    for (let ancestor = this.getParent(); ancestor && !ancestor.writer; ancestor = ancestor.getParent()) {
      if (ancestor.isSceneHidden() || ancestor.isRenderDelegated()) return true;
    }
    return false;
  }
  private syncHitRect(next: TWritten): void {
    if (
      this[placement].waiting ||
      this.hitBounds ||
      !this.writer ||
      (this.getHitRect === Component.prototype.getHitRect && !this.getParent())
    )
      return;
    const rect = this.getHitRect(this.writer.worldBounds(next));
    if (this[placement].unmounted || !this.writer.changeHitRect(rect)) return;
    if (rect) this.setHitBox(rect.x, rect.y, rect.x + rect.width, rect.y + rect.height);
    else this.removeHitBox();
  }
  private syncHitMask(written: TWritten): void {
    this.hitMask =
      written.parent === undefined && !this.getParent()?.usesSceneLevels()
        ? undefined
        : levelMaskOfPrimitives(written.primitives);
  }
  private hitShowing(): "hidden" | "outside" | "scene" {
    if (this.isHitBarrier()) return "hidden";
    let outside = this.isShownOutsideScene();
    let node: Component | undefined = this.getParent();
    while (node?.usesSceneLevels()) {
      if (node.isHitBarrier()) return "hidden";
      if (!outside) outside = node.isShownOutsideScene();
      node = node.getParent();
    }
    return outside ? "outside" : "scene";
  }

  private isChildDrawnHidden(): boolean {
    const { store } = this.runtime.scene;
    const element = this.written === undefined ? undefined : store.get(this.getSceneElementId());
    return element === undefined || store.isDrawnHidden(element as TSceneElement);
  }
  private rewriteChildren(): void {
    for (const child of this.getChildComponents()) {
      child.performRender();
    }
  }
  private readScenePlace(last = this.written): TScenePlace {
    try {
      const { x, y } = this.position();
      return { x, y, zIndex: this.getSceneZIndex() };
    } catch (error) {
      reportHookError(
        this.constructor.name,
        "getSceneOrigin() or getSceneZIndex()",
        "the element keeps its last place",
        error
      );
      return { x: last?.x ?? 0, y: last?.y ?? 0, zIndex: last?.zIndex ?? 0 };
    }
  }
  protected [prepareLevels](): TLevelOutput {
    const methods = {
      minimalistic: this.minimalistic?.bind(this),
      schematic: this.schematic?.bind(this),
      detailed: this.detailed?.bind(this),
    };
    const primitives =
      HAS_NODE_ENV && process.env.NODE_ENV !== "production"
        ? encodeLevelsWithDiagnostics(this.constructor.name, methods)
        : encodeLevels(methods);
    const previous = this.lastLevels;
    return previous && samePrimitives(previous.primitives, primitives)
      ? previous
      : { primitives, bounds: primitives.length ? elementBounds(primitives) : EMPTY_BOUNDS };
  }
  private runLevels(): TLevelOutput {
    const start = HAS_NODE_ENV && process.env.NODE_ENV !== "production" ? sceneComponentStats.start() : undefined;
    let output: TLevelOutput;
    try {
      if (this.buildDrawing) {
        const primitives = this.buildDrawing();
        output = { primitives, bounds: primitives.length ? elementBounds(primitives) : EMPTY_BOUNDS };
      } else output = this[prepareLevels]();
    } catch (error) {
      reportHookError(this.constructor.name, "a level method", "the scene element keeps its last primitives", error);
      output = this.lastLevels ?? EMPTY_LEVELS;
    }
    this.lastLevels = output;
    if (HAS_NODE_ENV && process.env.NODE_ENV !== "production" && start !== undefined) {
      sceneComponentStats.levelMs += performance.now() - start;
      sceneComponentStats.levelRuns++;
    }
    return output;
  }
  private syncSceneElement(place: TScenePlace, levels: TLevelOutput): void {
    const parent = this.getSceneParent();
    this.writeSceneElement({
      primitives: levels.primitives,
      bounds: levels.bounds,
      x: place.x,
      y: place.y,
      zIndex: place.zIndex,
      hidden: this.isWrittenHidden(),
      parent: parent?.elementId,
      childOrder: parent?.order ?? 0,
    });
  }
  protected updateScenePlacement(hidden: boolean, zIndex?: number): void {
    const writer = this.writer;
    if (!this.written || !writer?.isCurrent()) return;
    writer.update({ hidden, zIndex });
  }
  private checkPublishedLook(next: TWritten): void {
    // An owner mask can remove every primitive from an otherwise valid look.
    if (!next.primitives.length && this.lastLevels?.primitives.length) return;
    Publication.check(this, next, Boolean(this.box));
  }
  protected writeSceneElement(next: TWritten): void {
    if (this[placement].unmounted) return;
    const start = HAS_NODE_ENV && process.env.NODE_ENV !== "production" ? sceneComponentStats.start() : undefined;
    const written = this.written;

    if (written && this.writer?.isCurrent() && (written.nestedIn ?? written.parent) === next.parent) {
      const patch = this.writer.patch(next, this);
      const geometry = Publication.changesGeometry(patch);
      if (patch && (patch.x !== undefined || patch.y !== undefined || patch.hidden !== undefined))
        this.rewriteChildren();
      if (geometry || this.getHitRect !== Component.prototype.getHitRect) this.syncHitRect(next);
      if (!patch) return;
      if (patch.primitives !== undefined) {
        this.syncHitMask(next);
        if (HAS_NODE_ENV && process.env.NODE_ENV !== "production") this.checkPublishedLook(next);
      }
    } else if (!this.addSceneElement(next)) {
      this.hitMask = next.parent === undefined ? undefined : 0;
      return;
    }
    if (HAS_NODE_ENV && process.env.NODE_ENV !== "production" && start !== undefined) {
      sceneComponentStats.writeMs += performance.now() - start;
      sceneComponentStats.writes++;
    }
  }

  private addSceneElement(next: TWritten): boolean {
    const rewriting = Boolean(this.writer);
    this.writer?.dispose();
    const type = this.getSceneEntityType();
    this.writer = Publication.create(this, type, next, this.usesSceneLevels());
    if (!this.writer) return false;
    this.syncHitMask(next);
    if (type !== undefined)
      this.writer.bindStyle(
        { type, id: this.getEntityId() },
        this.getStyleTarget(),
        this.onSceneStyleChange?.bind(this)
      );
    this.syncHitRect(next);
    if (HAS_NODE_ENV && process.env.NODE_ENV !== "production") this.checkPublishedLook(next);
    if (rewriting) this.rewriteChildren();
    return true;
  }
}
