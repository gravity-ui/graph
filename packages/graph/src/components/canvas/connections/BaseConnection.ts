import { effect, untracked } from "@preact/signals-core";

import { Component, pointerTargetAfter } from "../../../lib/scene/Component";
import type { CanvasContext, ComponentDispatchEvent, TComponentState } from "../../../lib/scene/Component";
import { GraphComponent } from "../../../lib/scene/GraphComponent";
import { arrange, attachModel, readModel, releaseModel } from "../../../lib/scene/lifecycle";
import { hoveredTag, selectedTag } from "../../../services/tags/builtinTags";
import { ConnectionState, TConnection, TConnectionId } from "../../../store/connection/ConnectionState";
import { TPoint, TRect } from "../../../utils/types/shapes";
import { TAnchor } from "../anchors";
import { Block } from "../blocks/Block";

export type TBaseConnectionProps = {
  id: TConnectionId;
};

export type TBaseConnectionState = TComponentState &
  TConnection & {
    hovered?: boolean;
  };

export class BaseConnection<
  Props extends TBaseConnectionProps = TBaseConnectionProps,
  State extends TComponentState = TComponentState,
  Context extends CanvasContext = CanvasContext,
  Connection extends TConnection = TConnection,
> extends GraphComponent<Props, State, Context, Connection> {
  public static override readonly readsPorts = true;
  public override [readModel](): Connection {
    return this.connectedState.$state.peek();
  }
  protected override usesSceneLevels(): boolean {
    return false;
  }
  protected override getSceneEntityType(): string {
    return "connection";
  }
  protected override invalidate(): void {
    this.geometryDirty = true;
    this.performRender();
  }
  public static override entityType = "connection";

  protected get sourceBlock(): Block | undefined {
    return this.connectedState.$sourceBlock.value?.getViewComponent();
  }

  protected get targetBlock(): Block | undefined {
    return this.connectedState.$targetBlock.value?.getViewComponent();
  }

  protected get sourceAnchor(): TAnchor | undefined {
    const id = this.connectedState.sourceAnchorId;
    return id === undefined ? undefined : this.sourceBlock?.connectedState.getAnchorData(id);
  }

  protected get targetAnchor(): TAnchor | undefined {
    const id = this.connectedState.targetAnchorId;
    return id === undefined ? undefined : this.targetBlock?.connectedState.getAnchorData(id);
  }

  public connectionPoints: [TPoint, TPoint] | undefined;

  protected connectedState: ConnectionState<Connection>;

  protected bBox: [minX: number, minY: number, maxX: number, maxY: number] = [0, 0, 0, 0];
  protected geometryDirty = false;
  private hitBoxNeedsRestore = true;
  constructor(props: Props, parent?: Component) {
    super(props, parent);
    const connectionState = this.context.graph.rootStore.connectionsList.getConnectionState(this.props.id);
    if (!connectionState) throw new Error(`Cannot bind Connection to missing connection ${this.props.id}`);
    this.connectedState = connectionState as ConnectionState<Connection>;
    this.connectedState.setViewComponent(this);
    this.model = this.connectedState.$state.peek();
  }
  public getEntityId() {
    return this.props.id;
  }
  public get isHovered() {
    return this.context.graph.scene.tags.peekOf("connection", this.props.id).has(hoveredTag);
  }
  public isSelected(): boolean {
    return this.connectedState.isSelected();
  }

  /** Only the standard retained line can get its entire selection style from the scene. */
  protected get usesSceneSelection(): boolean {
    return false;
  }

  /** Custom lines read the current view of hover. Selection stays in the selection bucket. */
  public lineInputs(): TBaseConnectionState {
    const hovered = this.isHovered;
    return hovered || "hovered" in this.model ? { ...this.model, hovered } : this.model;
  }

  private declare stopObserving?: () => void;

  public override [attachModel]() {
    this.geometryDirty = true;
    const state = this.connectedState;
    const tags = this.usesSceneSelection ? undefined : this.context.graph.scene.tags.$of("connection", this.props.id);
    let initial = true;
    let selected: boolean | undefined;
    let hidden: boolean;
    let geometry: [TPoint, TPoint] | undefined;
    this.stopObserving = effect(() => {
      const nextGeometry = state.$geometry.value;
      const nextSelected = tags?.value.has(selectedTag);
      const nextHidden = state.$hidden.value;
      const reroute =
        nextGeometry !== geometry &&
        !(nextGeometry && this.connectionPoints && this.canReuseRoute(this.connectionPoints, nextGeometry));
      const layout = reroute || selected !== nextSelected;
      const visibility = nextHidden !== hidden;
      selected = nextSelected;
      geometry = nextGeometry;
      hidden = nextHidden;
      if (!initial) {
        untracked(() => {
          if (layout) this.invalidate();
          else if (visibility) this.invalidateAppearance();
        });
      }
      initial = false;
    });
  }

  /** Custom routes may depend on the port owner even when both endpoint positions stay the same. */
  protected canReuseRoute(_current: [TPoint, TPoint], _next: [TPoint, TPoint]): boolean {
    return false;
  }

  protected invalidateAppearance() {
    this.performRender();
  }
  public override [arrange](_prev: unknown, changed: boolean, _tags: boolean) {
    if (changed || this.geometryDirty) this.updatePoints();
  }
  public override getEntityBinding() {
    return this.connectedState;
  }
  protected hasGeometry(): boolean {
    return this.connectedState.$geometry.value !== undefined;
  }
  protected override isRenderAllowed(): boolean {
    if (!this.isEntityAvailable() || !this.hasGeometry()) return false;
    if (this.connectedState.$hidden.value) return false;
    return super.isRenderAllowed();
  }

  protected override onDispatchedEvent(event: ComponentDispatchEvent): void {
    super.onDispatchedEvent(event);
    if (event.type === "pointerenter" || event.type === "pointerleave") {
      this.setHoveredTag(pointerTargetAfter(event) === this);
      this.invalidate();
    }
  }
  public override [releaseModel]() {
    this.stopObserving?.();
    this.stopObserving = undefined;
    this.connectedState?.unsetViewComponent(this);
  }
  public updateGeometry(): void {
    if (!this.isMounted()) return;
    this.updatePoints();
    this.performRender();
  }

  protected updatePoints(additionalPoints?: TPoint[], props: Props = this.props): void {
    this.readConnectionPoints();
    this.updateBounds(additionalPoints, props);
  }
  protected readConnectionPoints(): void {
    this.geometryDirty = false;
    const geometry = this.connectedState.$geometry.value;
    this.connectionPoints = geometry ? [{ ...geometry[0] }, { ...geometry[1] }] : undefined;
  }
  protected updateBounds(additionalPoints?: TPoint[], props: Props = this.props): void {
    if (!this.isEntityAvailable() || !this.hasGeometry()) {
      this.bBox = [0, 0, 0, 0];
      this.removeHitBox();
      this.hitBoxNeedsRestore = true;
      this.performRender();
      return;
    }
    const points = this.collectBoundsPoints(props);
    if (additionalPoints) {
      points.push(...additionalPoints);
    }
    const x = points.map((p) => p.x).filter(Number.isFinite);
    const y = points.map((p) => p.y).filter(Number.isFinite);
    this.bBox = x.length && y.length ? [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)] : [0, 0, 0, 0];
    this.updateHitBox();
  }
  protected collectBoundsPoints(props: Props = this.props): TPoint[] {
    return this.collectBBoxPoints(props);
  }

  protected collectBBoxPoints(_props: Props = this.props): TPoint[] {
    if (!this.connectionPoints) {
      return [];
    }
    return [this.connectionPoints[0], this.connectionPoints[1]];
  }

  protected getBBox(): Readonly<[sourceX: number, sourceY: number, targetX: number, targetY: number]> {
    return this.bBox;
  }

  protected override getHitBoxRect(): TRect {
    const [minX, minY, maxX, maxY] = this.getBBox();
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  protected getHitBoxPadding(): number {
    return this.context.constants.connection.THRESHOLD_LINE_HIT;
  }

  protected updateHitBox(): void {
    const { x, y, width, height } = this.getHitBoxRect();
    const padding = this.getHitBoxPadding();
    this.setHitBox(x - padding, y - padding, x + width + padding, y + height + padding, this.hitBoxNeedsRestore);
    this.hitBoxNeedsRestore = false;
  }
}
