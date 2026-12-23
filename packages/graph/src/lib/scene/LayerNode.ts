import { HAS_NODE_ENV } from "../../utils/development";
import { TreeHost } from "../TreeHost";
import { constructing } from "../construction";
import type { TTileRect } from "../culling/TileIndex";
import type { TTreeCullingOptions } from "../culling/TreeCulling";
import type {
  ChildDescriptor,
  ComponentConstructor,
  ComponentDescriptor,
  ComponentProps,
  CoreComponentContext,
  CoreComponentProps,
  DescriptorProps,
  FactoryArguments,
  OptionalFactoryProps,
  TComponentMode,
} from "../descriptors";
import { CheckedDescriptor } from "../descriptors";
import { warnDetachedFrameHooks } from "../detachedWarning";
import { assign } from "../utils";

import {
  accept,
  commitInputs,
  disposed,
  hasInputs,
  identity,
  mounted,
  paint,
  placement,
  prepare,
  receive,
  start,
} from "./lifecycle";

export type TComponentState = Record<string, unknown>;
export type TComponentProps = CoreComponentProps;
export type TComponentContext = CoreComponentContext;

/** Immutable references from the previous preparation and the final data of this one. */
export type ChildInputs<S, P, M = unknown> = {
  readonly state: Readonly<S>;
  readonly props: Readonly<P>;
  readonly model: M;
};

type Pending<P, S> = { nextProps?: P; nextState?: S; removedStateKeys?: Set<string>; stateComparedWithProps?: boolean };
const refs = Symbol("refs");
const dataSlot = Symbol("pending");

/** A component has one owner and one scheduling backend. Only imperative roots need a tree. */
/** Only canvas layers and their imperative helpers have a walk. */
export class LayerNode<
  Props extends TComponentProps = TComponentProps,
  State extends TComponentState = TComponentState,
  Context extends TComponentContext = TComponentContext,
> {
  public static readonly mode: TComponentMode = "immediate";
  public static readonly sceneManaged: boolean = false;
  public static readonly readsPorts: boolean = false;
  public props: Props;
  public context: Context;
  public state = {} as State;
  protected readonly __comp: TreeHost;
  private declare [refs]?: Record<string, LayerNode | undefined>;
  public get $(): Record<string, LayerNode | undefined> {
    return (this[refs] ??= Object.create(null));
  }
  private declare [dataSlot]?: Pending<Props, State>;
  protected get __data(): Pending<Props, State> {
    return (this[dataSlot] ??= {});
  }

  constructor(props: Props, parent?: LayerNode) {
    const frame = constructing(this, parent);
    this.props = props ?? ({} as Props);
    this.context = (frame?.context ?? parent?.context ?? {}) as Context;
    const type = this.constructor as typeof LayerNode;
    const retained = type.mode === "retained";
    if (HAS_NODE_ENV && process.env.NODE_ENV !== "production" && retained) warnDetachedFrameHooks(type);
    this.__comp = new TreeHost(this, parent, retained);
  }

  public get [placement]() {
    return this.__comp;
  }
  protected get walkNode() {
    const node = this.__comp.treeNode;
    if (!node) throw new Error("Cannot walk a scene component");
    return node;
  }
  public get zIndex(): number {
    return this.walkNode.zIndex;
  }
  public set zIndex(index: number) {
    this.walkNode.updateZIndex(index);
    this.performRender();
  }
  public get renderOrder(): number {
    return this.walkNode.renderOrder;
  }
  public performRender = (): void => {
    const host = this.__comp;
    host.request();
  };
  public getParent(): LayerNode | undefined {
    return this.__comp.parent;
  }
  public getChild(key: string | number): LayerNode | undefined {
    const host = this.__comp;
    const id = String(key);
    return host.children.get(id);
  }
  protected getChildComponents(): readonly LayerNode[] {
    const host = this.__comp;
    return host.childrenKeys.flatMap((key) => host.children.get(key) ?? []);
  }
  public viewportChanged?(inViewport: boolean): void;
  public isIterated(): boolean {
    const host = this.__comp;
    return host.isIterated();
  }
  public isInViewport(): boolean {
    const host = this.__comp;
    return host.isInViewport();
  }
  protected isCulledByViewport(): boolean {
    return (this.walkNode.host ?? this.walkNode).scope !== undefined;
  }
  protected getCullingViewport(): TTileRect | undefined {
    return (this.walkNode.host ?? this.walkNode).scope?.frameViewport;
  }
  protected setChildrenCulling(options: TTreeCullingOptions | undefined): void {
    if (options && this.__comp.detached)
      throw new Error(`${this.constructor.name} is retained and cannot cull: the frame does not walk it`);
    this.walkNode.setCulling(options);
  }
  protected setCullingBounds(x: number, y: number, x2: number, y2: number): void {
    this.walkNode.setBounds(x, y, x2, y2);
  }
  protected unmount(): void {}
  protected render(): void {}
  protected updateChildren(): void | ChildDescriptor[] {}
  protected didMount?(): void;
  protected shouldReceiveParentProps(_props: Readonly<Props> | undefined): boolean {
    return true;
  }
  protected modelChild(_descriptor: ChildDescriptor): LayerNode | undefined | null {
    return null;
  }
  public [identity](descriptor: ChildDescriptor) {
    return this.modelChild(descriptor);
  }
  public [receive](props: CoreComponentProps | undefined): boolean {
    return this.shouldReceiveParentProps(props as Props | undefined);
  }

  public [accept](props: CoreComponentProps | undefined, complete: boolean): void {
    if (complete) this.receiveDescriptor(props);
    else if (this[receive](props)) this.setProps<keyof Props>(props as Props);
  }
  public [disposed](): void {
    const host = this.__comp;
    if (!host || host.unmounted) return;
    host.unmounted = true;
    try {
      host.unmount();
    } finally {
      try {
        this.unmount();
      } finally {
        this[dataSlot] = undefined;
        this[refs] = undefined;
      }
    }
  }
  protected __updateChildren(): void {
    const next = this.updateChildren();
    const host = this.__comp;
    host.reconcile(next);
  }
  /** @internal Whether an extension uses its own parent-props lifecycle hooks. */
  public static hasParentPropsOverrides(extension: LayerNode, base: LayerNode): boolean {
    return (
      extension.shouldReceiveParentProps !== base.shouldReceiveParentProps ||
      extension.setProps !== base.setProps ||
      extension.propsChanged !== base.propsChanged
    );
  }

  protected firstIterate = true;

  /** willMount() runs once, even when the first frame prepares this component more than once. */
  private mountNotified = false;
  protected firstRender = true;
  protected firstUpdateChildren = true;

  protected shouldRender = true;
  protected childrenDirty = true;

  protected prepareLayout?(_state: State, _props: Props, _changed: boolean): void;

  protected prepareChildren(_state: State, _props: Props, changed: boolean): void {
    if (!changed || this.childrenDirty || !this.childrenDependOnData()) return;
    if ("shouldUpdateChildren" in this && typeof this.shouldUpdateChildren === "function") {
      this.childrenDirty = this.shouldUpdateChildren(
        { state: _state, props: _props, model: undefined },
        { state: this.state, props: this.props, model: undefined }
      );
    } else this.childrenDirty = true;
  }

  /** Used when legacy code reads model fields through a local state view. */
  protected copyLocalState(): State {
    return { ...this.state };
  }

  /** Most local components may derive children from any input. */
  protected childrenDependOnData(): boolean {
    return this.updateChildren !== LayerNode.prototype.updateChildren;
  }

  protected shouldRenderChildren = true;

  protected willMount() {
    // noop
  }

  public setContext<K extends keyof Context>(context: Partial<Pick<Context, K>>) {
    this.shouldRenderChildren = true;
    this.childrenDirty = true;
    const nextContext = { ...this.context, ...context };
    this.willApplyData?.(this.props, this.state, nextContext);
    this.context = nextContext;
    for (const child of this.getChildComponents()) child.setContext(nextContext);
    this.performRender();
    this.contextChanged(this.context);
  }

  public setProps(updater: (previous: Readonly<Props>) => Partial<Props>): void;
  public setProps<K extends keyof Props>(patch?: Pick<Props, K>): void;
  public setProps<K extends keyof Props>(patch?: Pick<Props, K> | ((previous: Readonly<Props>) => Partial<Props>)) {
    if (patch === undefined || this.__comp.unmounted) return;
    const props = typeof patch === "function" ? patch(this[dataSlot]?.nextProps ?? this.props) : patch;

    const data = this.__data;

    const first = !data.nextProps;
    assign((data.nextProps ??= assign({}, this.props)), props);
    this.scheduleInputs(first);
  }

  protected receiveDescriptor(props: CoreComponentProps | undefined): void {
    this.__data.nextProps = {} as Props;
    this.setProps<keyof Props>((props ?? {}) as Props);
  }

  public getState() {
    const next = this[dataSlot]?.nextState;

    return next ? this.applyPendingState({ ...this.state }, next) : this.state;
  }

  private applyPendingState(target: State, next: State): State {
    if (this.__data.removedStateKeys) {
      for (const key of this.__data.removedStateKeys) delete target[key];
    }
    return assign(target, next);
  }

  protected setState(updater: (previous: Readonly<State>) => Partial<State>): void;
  protected setState<K extends keyof State>(patch: Pick<State, K>): void;
  protected setState<K extends keyof State>(patch: Pick<State, K> | ((previous: Readonly<State>) => Partial<State>)) {
    if (this.__comp.unmounted) return;
    const state = typeof patch === "function" ? patch(this.getState()) : patch;
    const data = this.__data;
    if (data.stateComparedWithProps) data.stateComparedWithProps = false;

    const first = !data.nextState;
    assign((data.nextState ??= this.copyLocalState()), state);
    this.scheduleInputs(first);
  }

  private scheduleInputs(first: boolean): void {
    if (first) this.performRender();
  }
  /** Queue removals from a complete data snapshot alongside pending component updates. */
  protected clearRemovedData(previous: object, next: object, retainedKeys: readonly string[]): void {
    const data = this.__data;
    for (const key of Object.keys(previous)) {
      if (Object.prototype.hasOwnProperty.call(next, key) || retainedKeys.includes(key)) continue;
      if (!data.nextState) {
        data.nextState = { ...this.state };
        this.performRender();
      }
      if (data.stateComparedWithProps) data.stateComparedWithProps = false;
      delete data.nextState[key];
      (data.removedStateKeys ??= new Set()).add(key);
    }
  }

  protected propsChanged(_nextProps: Props): void {
    // noop
  }

  protected stateChanged(_nextState: State): void {
    // noop
  }

  protected contextChanged(_nextContext: Context): void {
    // noop
  }

  /**
   * Before committing queued props/state, or a synchronous context update. A stateChanged hook can amend a joint
   * update after props already committed. In that case the first comparison against the old props no longer holds.
   */
  protected willApplyData?(nextProps: Props, nextState: State, nextContext: Context, derivedAfterProps?: boolean): void;

  protected checkData() {
    const data = this[dataSlot];
    if (!data) return false;
    let updated = false;

    if (data.nextProps !== undefined) {
      this.propsChanged(data.nextProps);
      this.willApplyData?.(data.nextProps, data.nextState ?? this.state, this.context);
      assign(this.props, data.nextProps);
      data.nextProps = undefined;
      updated = true;
    }

    if (data.nextState !== undefined) {
      if (updated && this.willApplyData) data.stateComparedWithProps = true;
      this.stateChanged(data.nextState);
      if (!updated || data.stateComparedWithProps === false) {
        this.willApplyData?.(this.props, data.nextState, this.context, updated);
      }
      data.stateComparedWithProps = undefined;
      this.applyPendingState(this.state, data.nextState);
      data.removedStateKeys = undefined;
      data.nextState = undefined;
      updated = true;
    }
    return updated;
  }

  protected willRender() {
    // noop
  }
  protected didRender() {
    // noop
  }

  protected renderLifeCycle() {
    this.willRender();
    this.render();
    this.didRender();

    this.firstRender = false;
  }

  protected willUpdateChildren() {
    // noop
  }
  protected didUpdateChildren() {
    // noop
  }

  protected childrenLifeCycle() {
    this.willUpdateChildren();
    this.__updateChildren();
    this.didUpdateChildren();

    this.firstUpdateChildren = false;
  }

  protected willIterate(): void {
    if (this.firstIterate) this[start]();
  }
  protected didIterate(): void {}
  protected willNotRender(): void {}
  protected isRenderAllowed(): boolean {
    return true;
  }
  public prepareUpdate(): boolean {
    const host = this.__comp;
    return host.prepareUpdate();
  }
  public iterate(): boolean {
    return this.__comp.iterate();
  }

  public [commitInputs](): boolean {
    return this.checkData();
  }

  public [hasInputs](): boolean {
    const data = this[dataSlot];
    return Boolean(data?.nextProps || data?.nextState);
  }

  public [start](): void {
    if (this.mountNotified) return;
    this.willMount();
    this.mountNotified = true;
  }

  public [prepare](): boolean {
    const host = this.__comp;
    this.checkData();
    if (host.unmounted) return false;

    this.willIterate();

    if (this.childrenDirty && !host.unmounted) this.prepareOwnedChildren();
    if (host.detached) this.firstIterate = false;
    return this.shouldRenderChildren;
  }
  private prepareOwnedChildren(): void {
    this.childrenDirty = false;
    try {
      this.childrenLifeCycle();
    } catch (error) {
      this.childrenDirty = true;
      throw error;
    }
  }

  public [mounted](invoke: boolean): boolean {
    if (invoke) this.didMount?.();
    return Boolean(this.didMount);
  }
  public [paint](visible: boolean): boolean {
    if (visible && this.shouldRender && this.isRenderAllowed()) this.renderLifeCycle();
    else this.willNotRender();
    this.didIterate();
    this.firstIterate = false;
    return this.shouldRenderChildren;
  }
  public static create<C extends ComponentConstructor>(this: C, ...args: FactoryArguments<C>): ComponentDescriptor<C> {
    // Preserve omitted arguments so custom constructor defaults run; CoreComponent normalizes its own props.
    const props = args[0] as DescriptorProps<C>;
    return new CheckedDescriptor(props, args[1] ?? {}, this);
  }

  public static mount<C extends ComponentConstructor>(
    LayerNode: C,
    ...args: OptionalFactoryProps<C> extends true
      ? [props?: ComponentProps<NoInfer<C>>]
      : [props: ComponentProps<NoInfer<C>>]
  ): InstanceType<C> {
    const root = Reflect.construct(LayerNode, [args[0]]) as InstanceType<C>;

    const scheduler = root.__comp.context.scheduler;
    scheduler.setRoot(root.walkNode);
    scheduler.scheduleUpdate();
    return root;
  }
  public static unmount(view: LayerNode): void {
    view[disposed]();
  }
  public static applyUpdatesNow(view: LayerNode, passes = 3): void {
    const host = view.__comp;
    if (host.unmounted) return;
    host.applyNow(passes);
  }
  public static update(root: LayerNode): void {
    if (!root.__comp.parent) root.__comp.context.scheduler.performUpdate();
  }
}
