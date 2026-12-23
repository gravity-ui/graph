import { batch } from "@preact/signals-core";

import type { TGraphLayerContext } from "../../components/canvas/layers/graphLayer/GraphLayer";
import type { EventObserver, GraphEventMap, GraphEventName, GraphEventOptions } from "../../graphEvents";
import type { PortState, TPort, TPortId } from "../../store/connection/port/Port";
import { addTypedEventListener } from "../../utils/eventListener";
import type { TypedEventListener } from "../../utils/eventListener";

import { Component } from "./Component";
import type { ComponentProps, TComponentState } from "./Component";
import { closeResources, placement } from "./lifecycle";

export type CanvasContext = TGraphLayerContext & { affectsUsableRect?: boolean };

/** Access to the graph of this root. No global current graph and no per-instance theme observer. */
export class GraphComponent<
  Props extends ComponentProps = ComponentProps,
  State extends TComponentState = TComponentState,
  Context extends CanvasContext = CanvasContext,
  Model = unknown,
> extends Component<Props, State, Context, Model> {
  constructor(props: Props, parent?: Component) {
    super(props, parent);
    if (!this.context.graph) throw new Error("Mount GraphComponent in a graph scene");
  }
  protected get graph() {
    return this.context.graph;
  }
  protected get camera() {
    return this.graph.cameraService;
  }
  protected get colors() {
    return this.graph.graphColors;
  }
  protected get constants() {
    return this.graph.graphConstants;
  }
  private declare ownedPorts?: Map<TPortId, PortState>;
  public getPorts(): PortState[] {
    return this.ownedPorts ? Array.from(this.ownedPorts.values()) : [];
  }
  public override [closeResources](): void {
    const ports = this.ownedPorts;
    if (!ports) return;
    this.ownedPorts = undefined;
    batch(() => ports.forEach((port) => this.graph.rootStore.connectionsList.releasePort(port.id, this)));
  }
  protected get ports(): Map<TPortId, PortState> {
    return (this.ownedPorts ??= new Map());
  }
  public createPort(id: TPortId) {
    if (this[placement].unmounted) throw new Error("Cannot claim a port after unmount");
    const port = this.context.graph.rootStore.connectionsList.claimPort(id, this);
    this.ports.set(id, port);
    return port;
  }
  public getPort(id: TPortId): PortState {
    return this.ownedPorts?.get(id) ?? this.createPort(id);
  }

  public updatePort<T = unknown>(id: TPortId, portChanges: Partial<TPort<T>>): void {
    const port = this.getPort(id);
    port.updatePort(portChanges);
  }
  protected onGraphEvent<K extends GraphEventName>(
    eventName: K,
    handler: EventObserver<GraphEventMap[NoInfer<K>]>,
    options?: GraphEventOptions | boolean
  ): () => void {
    const unsubscribe = this.context.graph.on(eventName, handler, options);
    this.registerCleanup(unsubscribe);
    return unsubscribe;
  }

  protected onRootEvent<K extends keyof HTMLElementEventMap>(
    eventName: K,
    handler: TypedEventListener<HTMLElementEventMap[NoInfer<K>], HTMLElement>,
    options?: AddEventListenerOptions | boolean
  ): () => void {
    const { layer } = this.context;
    let off: (() => void) | undefined;
    const stop = layer.$attached.subscribe((attached) => {
      off?.();
      const root = layer.context.root;
      off = attached && root ? addTypedEventListener(root, eventName, handler, options) : undefined;
    });
    const release = () => {
      stop();
      off?.();
      off = undefined;
    };
    this.registerCleanup(release);
    return release;
  }
}
