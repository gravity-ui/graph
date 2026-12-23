import {
  Anchor,
  CanvasBlock,
  Component,
  EAnchorType,
  ESelectionStrategy,
  GraphComponent,
  Layer,
  createAnchorPortId,
  createBlockPointPortId,
} from "@gravity-ui/graph";
import type {
  GraphDragStartEvent,
  GraphEventsDefinitions,
  LayerContext,
  LayerProps,
  PortState,
  TBlockId,
  TCameraState,
  TConnection,
  TPoint,
} from "@gravity-ui/graph";
import RBush from "rbush";

import { renderIcon } from "./renderIcon";
import type {
  IPortConnectionMeta,
  TConnectionAllowedContext,
  TConnectionEditingIcon,
  TConnectionStartContext,
  TDrawLineFunction,
} from "./types";

/**
 * Default search radius for port detection and snapping in pixels
 */
const PORT_SEARCH_RADIUS = 20;
const DEFAULT_LINE_WIDTH = 3;

export type TConnectionEditingLayerProps = LayerProps & {
  /** Turns connection creation on or off. Default: `true`. */
  enabled?: boolean;
  /**
   * Veto default primary-button drag and pan on anchors, even when no connection starts.
   * Other tools may still claim the gesture. Default: `true`.
   */
  captureAnchors?: boolean;
  /** Filters the sources a connection may start from. */
  canStart?: (context: TConnectionStartContext) => boolean;
  /** Filters targets. A rejected target is treated as no target. */
  isConnectionAllowed?: (context: TConnectionAllowedContext) => boolean;
  /** Port detection and snapping radius in world pixels. Default: `20`. */
  searchRadius?: number;
  /** Icon shown at the cursor while there is no target. */
  createIcon?: TConnectionEditingIcon;
  /** Icon shown at the cursor while a target is hovered. */
  point?: TConnectionEditingIcon;
  /** Custom preview line renderer. */
  drawLine?: TDrawLineFunction;
  /** Preview line width in screen pixels, used without `drawLine`. Default: `3`. */
  lineWidth?: number;
  /** Preview line dash pattern, used without `drawLine`. Default: solid. */
  lineDash?: number[];
};

type TConnectionEditingLayerContext = LayerContext & {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
};

type TRejection = "snap" | "target";

type TSnappingPortBox = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  port: PortState;
};

/**
 * How the current connection was started.
 * - `port`: from a port with connection meta (`snappable`). Targets are ports with connection meta.
 * - `anchor`: from an anchor without connection meta. Targets are anchors of other blocks.
 * - `block`: Shift + drag from a block. Targets are other blocks.
 */
type TSourceKind = "port" | "anchor" | "block";

type TEndpointParams = {
  blockId?: TBlockId;
  anchorId?: string;
};

/** Role of a port in the connection: a block's default point port differs for sources and targets. */
type TEndpointRole = "source" | "target";

/**
 * ConnectionEditingLayer creates connections by drag and drop.
 *
 * Sources, in order of priority:
 * - a port with `meta[ConnectionEditingLayer.PortMetaKey].snappable` under the cursor;
 * - an anchor (when `useBlocksAnchors` is on);
 * - a block, while Shift is held.
 *
 * Targets snap to the nearest port with connection meta within `searchRadius`. Connections started from
 * an anchor or a block also accept another block's anchor or block under the cursor.
 *
 * Events: `connection-create-start`, `connection-create-hover`, `connection-created`,
 * `connection-create-drop`, `connection-create-cancel`.
 */
export class ConnectionEditingLayer extends Layer<TConnectionEditingLayerProps, TConnectionEditingLayerContext> {
  /**
   * Port metadata key. The symbol keeps the description used by the former `PortConnectionLayer`,
   * so port meta written for it keeps working.
   */
  public static readonly PortMetaKey: unique symbol = Symbol.for("PortConnectionLayer.PortMeta");

  private startState: TPoint | null = null;
  private endState: TPoint | null = null;

  private sourcePort?: PortState;
  private sourceKind?: TSourceKind;
  private targetPort?: PortState;

  private targetRevision = 0;
  private snappingPortsTree: RBush<TSnappingPortBox> | null = null;
  private isSnappingTreeOutdated = true;

  private cancelClaim?: () => void;

  constructor(props: TConnectionEditingLayerProps) {
    super({
      canvas: {
        zIndex: 4,
        classNames: ["no-pointer-events"],
        transformByCameraPosition: true,
        ...props.canvas,
      },
      ...props,
    });

    this.requireCanvas();
    this.setContext({
      graphCanvas: props.graph.getGraphCanvas(),
    });
  }

  protected afterInit(): void {
    // Reserve the anchor even if a component stops delivery before the connection tool can claim.
    this.onGraphEvent(
      "dragstart",
      (event) => {
        if (
          this.isEnabled() &&
          this.props.captureAnchors !== false &&
          event.pressEvent.button === 0 &&
          event.target instanceof Anchor
        ) {
          event.preventDefault();
        }
      },
      { capture: true }
    );
    this.onGraphEvent("dragstart", this.onDragStart);

    this.onSignal(this.context.graph.connections.ports.$ports, () => {
      this.isSnappingTreeOutdated = true;
      if (this.sourcePort && !this.isPortAvailable(this.sourcePort)) this.cancelNewConnection();
    });

    super.afterInit();
  }

  protected onCameraChange(_camera: TCameraState): void {
    this.isSnappingTreeOutdated = true;
  }

  /** Whether a connection is being dragged: the drag passed the threshold and the source is set. */
  private isCreating(): boolean {
    return this.sourcePort !== undefined;
  }

  public isEnabled(): boolean {
    // A listener can disable the layer between capture and the ordinary phase, before the next frame.
    return (this.__data.nextProps ?? this.props).enabled !== false;
  }

  public enable = (): void => {
    this.setProps({ enabled: true });
  };

  public disable = (): void => {
    this.setProps({ enabled: false });
    this.cancelNewConnection();
  };

  protected override propsChanged(nextProps: TConnectionEditingLayerProps): void {
    super.propsChanged(nextProps);
    if (nextProps.enabled === false) this.cancelNewConnection();
  }

  private get searchRadius(): number {
    return this.props.searchRadius || PORT_SEARCH_RADIUS;
  }

  private emitWithDefault<EventName extends keyof GraphEventsDefinitions>(
    eventName: EventName,
    payload: GraphEventsDefinitions[EventName],
    defaultAction: () => void
  ): void {
    const event = this.context.graph.emit(eventName, payload);
    if (!event.defaultPrevented) {
      defaultAction();
    }
  }

  private getConnectionMeta(port: PortState): IPortConnectionMeta | undefined {
    const metadata = port.meta;
    if (typeof metadata !== "object" || metadata === null || !(ConnectionEditingLayer.PortMetaKey in metadata))
      return undefined;
    const value = (metadata as Record<symbol, unknown>)[ConnectionEditingLayer.PortMetaKey];
    if (typeof value !== "object" || value === null) return undefined;
    // This symbol is the explicit ConnectionEditingLayer metadata contract.
    return value as IPortConnectionMeta;
  }

  /** A logical port remains useful for routing even while it cannot accept input. */
  private acceptsInput(port: PortState): boolean {
    const owner = port.owner;
    return (
      !(owner instanceof Component) ||
      owner.lod === undefined ||
      (owner.isPresented && owner.isHitOnLevel(this.context.graph.scene.$level.peek()))
    );
  }
  private isPortAvailable(port: PortState): boolean {
    return (
      this.context.graph.connections.getPort(port.id) === port &&
      !port.lookup &&
      port.owner !== undefined &&
      (!(port.owner instanceof Component) || port.owner.isEntityAvailable()) &&
      this.acceptsInput(port)
    );
  }

  private isSnappablePort(port: PortState): boolean {
    return Boolean(this.getConnectionMeta(port)?.snappable) && this.acceptsInput(port);
  }

  private onDragStart = (gesture: GraphDragStartEvent): void => {
    const { target, pressEvent, start } = gesture;
    if (
      !this.isEnabled() ||
      pressEvent.button !== 0 ||
      pressEvent.altKey ||
      pressEvent.ctrlKey ||
      pressEvent.metaKey ||
      !(target instanceof Component)
    )
      return;
    const source = this.resolveSource(target, pressEvent, start.world);
    if (!source || !this.isEnabled()) return;

    const { port, kind } = source;
    this.cancelClaim = gesture.claim({
      owner: "ConnectionEditingLayer",
      claimant: this,
      cursor: "crosshair",
      start: (_event, coords) => this.onStartConnection(port, kind, { x: coords[0], y: coords[1] }),
      move: (_event, coords) => this.onMoveNewConnection({ x: coords[0], y: coords[1] }),
      end: (_event, coords) => this.onEndNewConnection({ x: coords[0], y: coords[1] }),
      cancel: () => this.onCancelNewConnection(),
    });
  };

  private resolveSource(
    component: Component,
    event: PointerEvent,
    point: TPoint
  ): { port: PortState; kind: TSourceKind } | undefined {
    const source = this.findSource(component, event, point);
    if (!source) {
      return undefined;
    }
    if (this.props.canStart && !this.props.canStart({ sourcePort: source.port, sourceComponent: component, event })) {
      return undefined;
    }
    return source;
  }

  private findSource(
    component: Component,
    event: PointerEvent,
    point: TPoint
  ): { port: PortState; kind: TSourceKind } | undefined {
    if (component instanceof GraphComponent && component.getPorts().length > 0) {
      const port = this.context.graph.connections.ports.findPortAtPointByComponent(
        component,
        point,
        this.searchRadius,
        (candidate) => this.isSnappablePort(candidate)
      );
      if (port) {
        return { port, kind: "port" };
      }
    }

    if (component instanceof Anchor) {
      const port = component.getPorts()[0];
      if (port && this.context.graph.rootStore.settings.getConfigFlag("useBlocksAnchors")) {
        return { port, kind: "anchor" };
      }
      return undefined;
    }

    if (component instanceof CanvasBlock && event.shiftKey) {
      return { port: component.getOutputPort(), kind: "block" };
    }

    return undefined;
  }

  protected renderEndpoint(ctx: CanvasRenderingContext2D): void {
    if (!this.endState) return;
    ctx.beginPath();

    // Icons should remain constant size on screen, so scale them inversely to camera scale
    const scale = this.context.camera.getCameraScale();
    const iconSize = 24 / scale;
    const iconOffset = 12 / scale;
    const rect = { x: this.endState.x, y: this.endState.y - iconOffset, width: iconSize, height: iconSize };

    if (!this.targetPort && this.props.createIcon) {
      renderIcon(ctx, this.props.createIcon, rect);
    } else if (this.props.point) {
      ctx.fillStyle = this.props.point.fill || this.context.colors.canvas.belowLayerBackground;
      if (this.props.point.stroke) {
        ctx.strokeStyle = this.props.point.stroke;
      }
      renderIcon(ctx, this.props.point, rect);
    }
    ctx.closePath();
  }

  protected render(): void {
    this.resetTransform();
    if (!this.startState || !this.endState) {
      return;
    }
    const ctx = this.context.ctx;

    if (this.props.drawLine) {
      const { path, style } = this.props.drawLine(this.startState, this.endState);

      ctx.lineWidth = this.context.camera.limitScaleEffect(style.width || DEFAULT_LINE_WIDTH);
      ctx.strokeStyle = style.color;
      ctx.setLineDash(style.dash);
      ctx.stroke(path);
    } else {
      ctx.beginPath();
      ctx.lineWidth = this.context.camera.limitScaleEffect(this.props.lineWidth || DEFAULT_LINE_WIDTH);
      ctx.setLineDash(this.props.lineDash ?? []);
      ctx.strokeStyle = this.context.colors.connection.selectedBackground;
      ctx.moveTo(this.startState.x, this.startState.y);
      ctx.lineTo(this.endState.x, this.endState.y);
      ctx.stroke();
      ctx.closePath();
    }

    ctx.save();
    this.renderEndpoint(ctx);
    ctx.restore();
  }

  private onStartConnection(port: PortState, kind: TSourceKind, worldCoords: TPoint): void {
    if (!this.isPortAvailable(port)) {
      return;
    }

    const params = this.getEventParams(port, "source");

    // Port positions and metadata can change without replacing the port list.
    this.isSnappingTreeOutdated = true;
    this.sourcePort = port;
    this.sourceKind = kind;
    // A block has no single connection point: the line starts where the drag started.
    this.startState = kind === "block" ? { x: worldCoords.x, y: worldCoords.y } : { x: port.x, y: port.y };

    this.emitWithDefault(
      "connection-create-start",
      {
        blockId: params.blockId,
        anchorId: params.anchorId,
        sourcePort: port,
      },
      () => {
        if (this.sourcePort === port) this.selectPort(port, true);
      }
    );

    this.performRender();
  }

  private onMoveNewConnection(point: TPoint): void {
    if (!this.startState || !this.sourcePort) {
      return;
    }

    if (!this.isPortAvailable(this.sourcePort)) {
      this.cancelNewConnection();
      return;
    }

    const source = this.sourcePort;
    const { port: newTargetPort, snapPoint } = this.findTarget(point, source);
    // A target predicate can synchronously disable or remove this layer.
    if (this.sourcePort !== source) return;

    this.endState = snapPoint ? { x: snapPoint.x, y: snapPoint.y } : { x: point.x, y: point.y };
    this.performRender();

    // Handle target port change
    if (newTargetPort !== this.targetPort) {
      this.selectPort(this.targetPort, false);

      this.targetPort = newTargetPort;

      const sourceParams = this.getEventParams(this.sourcePort, "source");
      const targetParams = this.getEventParams(newTargetPort, "target");

      this.emitWithDefault(
        "connection-create-hover",
        {
          sourceBlockId: sourceParams.blockId,
          sourceAnchorId: sourceParams.anchorId,
          targetBlockId: targetParams.blockId,
          targetAnchorId: targetParams.anchorId,
          sourcePort: this.sourcePort,
          targetPort: newTargetPort,
        },
        () => {
          if (this.targetPort) {
            this.selectPort(this.targetPort, true);
          }
        }
      );
    }
  }

  /**
   * Finds the target for the current cursor position:
   * 1. the nearest snappable port within the search radius (the endpoint snaps to it);
   * 2. a snappable port under the cursor;
   * 3. for anchor/block sources, the anchor or block under the cursor.
   */
  private findTarget(
    point: TPoint,
    sourcePort: PortState
  ): { port?: PortState; snapPoint?: TPoint; directOnly?: boolean } {
    // A direct hit may revisit the same candidate. Never invoke a custom predicate twice for one lookup.
    let rejected: Map<PortState, TRejection> | undefined;
    const snapResult = this.findNearestSnappingPort(point, sourcePort, (port, reason) => {
      (rejected ??= new Map()).set(port, reason);
    });
    if (snapResult) {
      return { port: snapResult.port, snapPoint: snapResult.snapPoint };
    }

    let port = this.context.graph.connections.ports.findPortAtPoint(point, this.searchRadius, (p) => {
      return this.isSnappablePort(p) && Boolean(p.owner) && p.id !== sourcePort.id;
    });

    if (!port && this.sourceKind !== "port") {
      port = this.findComponentTargetPort(point, sourcePort);
    }

    if (!port) return {};
    const reason = rejected?.get(port);
    if (reason === "target" || !this.isTargetAllowed(sourcePort, port)) return {};
    // Direct hits still report the proposed endpoints so an editor can explain an invalid drop.
    // The automatic action must respect the same snap rule as the spatial search.
    return { port, directOnly: reason === "snap" || !this.canSnap(sourcePort, port, point) };
  }

  private findComponentTargetPort(point: TPoint, sourcePort: PortState): PortState | undefined {
    const component = this.context.graph.getElementOverPoint(point, [CanvasBlock, Anchor]);
    if (!component || !component.isEntityAvailable() || component === sourcePort.owner) {
      return undefined;
    }
    if (component instanceof Anchor) {
      return component.getPorts()[0];
    }
    if (component instanceof CanvasBlock) {
      if (this.sourceKind === "block" && sourcePort.owner === component) {
        return undefined;
      }
      return component.getInputPort();
    }
    return undefined;
  }

  private canSnap(sourcePort: PortState, targetPort: PortState, cursorPosition: TPoint, distance?: number): boolean {
    // A direct hit may not be in the spatial index (e.g. a port moved since its last build).
    const meta = this.getConnectionMeta(targetPort);
    if (
      meta?.snappable &&
      meta.snapCondition &&
      !meta.snapCondition({
        sourcePort,
        targetPort,
        cursorPosition,
        distance: distance ?? Math.hypot(targetPort.x - cursorPosition.x, targetPort.y - cursorPosition.y),
      })
    )
      return false;
    return true;
  }

  private isTargetAllowed(sourcePort: PortState, targetPort: PortState): boolean {
    return !this.props.isConnectionAllowed || this.props.isConnectionAllowed({ sourcePort, targetPort });
  }

  protected selectPort(port: PortState | undefined, select: boolean): void {
    if (!port || !this.isPortAvailable(port)) return;
    const component = port.owner;
    if (component instanceof Anchor) {
      // The anchor selection bucket does not resolve anchor components; select through the anchor state.
      component.getBlockState().onAnchorSelected(component.model.id, select);
      return;
    }
    if (component instanceof Component) {
      const bucket = this.context.graph.selectionService.getBucketByElement(component);
      if (!bucket) {
        return;
      }
      if (select) {
        bucket.select([component.getEntityId()], ESelectionStrategy.REPLACE);
      } else {
        bucket.deselect([component.getEntityId()]);
      }
    }
  }

  protected cancelNewConnection(): void {
    const cancel = this.cancelClaim;
    this.cancelClaim = undefined;
    if (cancel) cancel();
    else this.onCancelNewConnection();
  }

  private onCancelNewConnection(): void {
    this.cancelClaim = undefined;
    if (!this.isCreating()) return;
    const sourcePort = this.sourcePort;
    const targetPort = this.targetPort;
    this.resetState();
    this.selectPort(sourcePort, false);
    this.selectPort(targetPort, false);
    this.context.graph.emit("connection-create-cancel", { sourcePort, targetPort });
  }

  private resetState(): void {
    this.sourcePort = undefined;
    this.sourceKind = undefined;
    this.targetPort = undefined;
    this.startState = null;
    this.endState = null;
    this.performRender();
  }

  private onEndNewConnection(point: TPoint): void {
    this.cancelClaim = undefined;
    const sourcePort = this.sourcePort;
    const sourceKind = this.sourceKind;
    // The end point may come without a preceding update (a fast flick): it is still a complete drag.
    if (!sourcePort || !this.startState) {
      this.resetState();
      return;
    }

    if (!this.isPortAvailable(sourcePort)) {
      this.cancelNewConnection();
      return;
    }

    const { port: targetPort, directOnly } = this.findTarget(point, sourcePort);
    if (this.sourcePort !== sourcePort) return;

    this.selectPort(sourcePort, false);
    this.selectPort(this.targetPort, false);
    this.resetState();

    const sourceParams = this.getEventParams(sourcePort, "source");

    if (!targetPort) {
      this.context.graph.emit("connection-create-drop", {
        sourceBlockId: sourceParams.blockId,
        sourceAnchorId: sourceParams.anchorId,
        point,
        sourcePort,
      });
      return;
    }

    const connectable = this.canConnect(sourceKind, sourcePort, targetPort);
    // A drop that creates a port-mode connection reports no block IDs, like connection-created.
    const portMode = connectable && !this.getConnectionEndpoints(sourcePort, targetPort);
    const dropSourceParams = portMode ? {} : sourceParams;
    const dropTargetParams = portMode ? {} : this.getEventParams(targetPort, "target");

    if (connectable) {
      // Determine port types to ensure correct connection direction (OUT -> IN)
      const [actualSourcePort, actualTargetPort] =
        this.getPortType(sourcePort) === EAnchorType.IN && this.getPortType(targetPort) === EAnchorType.OUT
          ? [targetPort, sourcePort]
          : [sourcePort, targetPort];

      // The event describes the connection that the default action writes.
      const endpoints = this.getConnectionEndpoints(actualSourcePort, actualTargetPort);
      const actualSourceParams = endpoints?.source ?? {};
      const actualTargetParams = endpoints?.target ?? {};

      this.emitWithDefault(
        "connection-created",
        {
          sourceBlockId: actualSourceParams.blockId,
          sourceAnchorId: actualSourceParams.anchorId,
          targetBlockId: actualTargetParams.blockId,
          targetAnchorId: actualTargetParams.anchorId,
          sourcePort: actualSourcePort,
          targetPort: actualTargetPort,
        },
        () => {
          if (!directOnly) this.createConnection(actualSourcePort, actualTargetPort);
        }
      );
    }

    this.context.graph.emit("connection-create-drop", {
      sourceBlockId: dropSourceParams.blockId,
      sourceAnchorId: dropSourceParams.anchorId,
      targetBlockId: dropTargetParams.blockId,
      targetAnchorId: dropTargetParams.anchorId,
      point,
      sourcePort,
      targetPort,
    });
  }

  /**
   * Port sources connect to any target port. Anchor sources connect only to anchors of other blocks,
   * block sources only to other blocks.
   */
  private canConnect(kind: TSourceKind | undefined, sourcePort: PortState, targetPort: PortState): boolean {
    if (kind === "port" || this.isSnappablePort(targetPort)) {
      return true;
    }
    const source = sourcePort.owner;
    const target = targetPort.owner;
    if (kind === "anchor") {
      return source instanceof Anchor && target instanceof Anchor && source.model.blockId !== target.model.blockId;
    }
    if (kind === "block") {
      return source instanceof CanvasBlock && target instanceof CanvasBlock && source !== target;
    }
    return false;
  }

  /**
   * Writes the connection in one addressing mode:
   * - both ends are block point ports or anchor ports: block IDs (and anchor IDs);
   * - otherwise (any custom port): port IDs for both ends.
   */
  protected createConnection(source: PortState, target: PortState): void {
    if (!this.isPortAvailable(source) || !this.isPortAvailable(target)) return;
    const store = this.context.graph.connections;
    const endpoints = this.getConnectionEndpoints(source, target);
    if (endpoints) {
      const connection: TConnection = {
        sourceBlockId: endpoints.source.blockId,
        targetBlockId: endpoints.target.blockId,
      };
      if (endpoints.source.anchorId !== undefined) connection.sourceAnchorId = endpoints.source.anchorId;
      if (endpoints.target.anchorId !== undefined) connection.targetAnchorId = endpoints.target.anchorId;
      // Block and anchor connections have deterministic IDs.
      store.addConnection(connection);
      return;
    }
    const connection: TConnection = { sourcePortId: source.id, targetPortId: target.id };
    const existing = Array.from(store.$connectionsMap.value.values()).find(
      (state) => state.$sourcePortId.value === source.id && state.$targetPortId.value === target.id
    );
    if (existing) connection.id = existing.id;
    store.addConnection(connection);
  }

  private findNearestSnappingPort(
    point: TPoint,
    sourcePort: PortState,
    reject: (port: PortState, reason: TRejection) => void
  ): { port: PortState; snapPoint: TPoint } | null {
    this.rebuildSnappingTree();

    if (!this.snappingPortsTree) {
      return null;
    }

    const searchRadius = this.searchRadius;
    const candidates = this.snappingPortsTree.search({
      minX: point.x - searchRadius,
      minY: point.y - searchRadius,
      maxX: point.x + searchRadius,
      maxY: point.y + searchRadius,
    });

    let nearestPort: PortState | null = null;
    let nearestDistance = Infinity;

    for (const candidate of candidates) {
      const port = candidate.port;
      if (!this.isPortAvailable(port) || !this.isSnappablePort(port)) continue;
      // Preserve the index's box overlap rule with the current point if this port moved during the gesture.
      if (Math.abs(port.x - point.x) > 2 * searchRadius || Math.abs(port.y - point.y) > 2 * searchRadius) continue;

      // Skip source port
      if (port.id === sourcePort.id) {
        continue;
      }

      const distance = Math.hypot(port.x - point.x, port.y - point.y);

      if (!this.canSnap(sourcePort, port, point, distance)) {
        reject(port, "snap");
        continue;
      }
      if (!this.isTargetAllowed(sourcePort, port)) {
        reject(port, "target");
        continue;
      }

      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearestPort = port;
      }
    }

    if (!nearestPort) {
      return null;
    }

    return {
      port: nearestPort,
      snapPoint: { x: nearestPort.x, y: nearestPort.y },
    };
  }

  /**
   * Rebuild the RBush spatial index for snapping ports
   * Optimization: Only includes ports from components visible in viewport + padding
   */
  private rebuildSnappingTree(): void {
    const revision = this.context.graph.scene.runtime.deferredViews?.revision ?? 0;
    if (!this.isSnappingTreeOutdated && revision === this.targetRevision) return;
    this.targetRevision = revision;

    const snappingBoxes: TSnappingPortBox[] = [];
    const searchRadius = this.searchRadius;

    for (const component of this.context.graph.getElementsInViewport([Component])) {
      if (!(component instanceof GraphComponent)) continue;
      for (const port of component.getPorts()) {
        // Skip ports in lookup state (no valid coordinates)
        if (port.lookup) continue;

        if (this.isSnappablePort(port)) {
          snappingBoxes.push({
            minX: port.x - searchRadius,
            minY: port.y - searchRadius,
            maxX: port.x + searchRadius,
            maxY: port.y + searchRadius,
            port,
          });
        }
      }
    }

    this.snappingPortsTree = new RBush<TSnappingPortBox>(9);
    if (snappingBoxes.length > 0) {
      this.snappingPortsTree.load(snappingBoxes);
    }

    this.isSnappingTreeOutdated = false;
  }

  /**
   * Determine the port type (IN or OUT)
   * @returns EAnchorType.IN, EAnchorType.OUT, or null if the port has no specific direction
   */
  private getPortType(port: PortState): EAnchorType | null {
    const component = port.owner;
    if (component instanceof Anchor) {
      const anchorType = component.model.type;
      if (anchorType === EAnchorType.IN || anchorType === EAnchorType.OUT) {
        return anchorType;
      }
    }
    return null;
  }

  /**
   * Block address of a port: a block's default point port for the role (`_output` for sources,
   * `_input` for targets) or an anchor port. Any other port, including a custom port on a block,
   * has no block address.
   */
  protected getBlockEndpoint(port: PortState | undefined, role: TEndpointRole): TEndpointParams | undefined {
    const component = port?.owner;
    if (!port || !component) {
      return undefined;
    }
    if (component instanceof Anchor) {
      const { blockId, id: anchorId } = component.model;
      return port.id === createAnchorPortId(blockId, anchorId) ? { blockId, anchorId } : undefined;
    }
    if (component instanceof CanvasBlock) {
      const blockId = component.connectedState.id;
      if (port.id === createBlockPointPortId(blockId, role === "target")) {
        return { blockId };
      }
      const anchor = component.connectedState.$anchors.value.find(
        (state) => createAnchorPortId(blockId, state.id) === port.id
      );
      return anchor ? { blockId, anchorId: anchor.id } : undefined;
    }
    return undefined;
  }

  /** Block addresses of both ends, or `undefined` when the connection must be written with port IDs. */
  private getConnectionEndpoints(
    source: PortState,
    target: PortState
  ): { source: TEndpointParams; target: TEndpointParams } | undefined {
    const sourceEndpoint = this.getBlockEndpoint(source, "source");
    const targetEndpoint = this.getBlockEndpoint(target, "target");
    return sourceEndpoint && targetEndpoint ? { source: sourceEndpoint, target: targetEndpoint } : undefined;
  }

  /** Block and anchor IDs for event payloads; empty for a port without a block address. */
  protected getEventParams(port: PortState | undefined, role: TEndpointRole): TEndpointParams {
    return this.getBlockEndpoint(port, role) ?? {};
  }

  protected override unmountLayer(): void {
    try {
      this.cancelNewConnection();
    } finally {
      super.unmountLayer();
    }
  }

  public override unmount(): void {
    try {
      super.unmount();
    } finally {
      this.snappingPortsTree = null;
    }
  }
}
