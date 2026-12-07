import type { GraphEventContext, GraphEventTarget } from "../../graphEvents";

export type EventDeliveryPhase = "capture" | "normal" | "afterDispatch";
export interface DragClaimContext {
  recipient: GraphEventTarget;
  phase: Exclude<EventDeliveryPhase, "afterDispatch">;
  signals: readonly AbortSignal[];
}
type Delivery = {
  target: GraphEventTarget;
  phase: EventDeliveryPhase;
  canDecide: boolean;
  getDragSignals?: () => readonly AbortSignal[];
};

export class GraphEvent<K extends string = string, T extends GraphEventTarget = GraphEventTarget>
  implements GraphEventContext<K, T>
{
  private delivery: Delivery | null = null;
  private prevented = false;
  private stopped = false;

  private constructor(
    public readonly type: K,
    public readonly target: T,
    public readonly cancelable: boolean
  ) {}

  public readonly preventDefault = (): void => {
    if (this.cancelable && this.delivery?.canDecide) this.prevented = true;
  };

  public readonly stopPropagation = (): void => {
    if (this.delivery?.canDecide) this.stopped = true;
  };

  public get currentTarget(): GraphEventTarget | null {
    return this.delivery?.target ?? null;
  }

  public get defaultPrevented(): boolean {
    return this.prevented;
  }

  public get propagationStopped(): boolean {
    return this.stopped;
  }

  public static create<K extends string, T extends GraphEventTarget, P extends object>(
    type: K,
    target: T,
    payload: P,
    cancelable = true
  ): GraphEvent<K, T> & P {
    const event = new GraphEvent(type, target, cancelable);
    const data = Object.entries(payload).filter(([key]) => !(key in event));
    return Object.assign(event, Object.fromEntries(data)) as GraphEvent<K, T> & P;
  }

  public static withTarget(
    event: GraphEventContext<string>,
    target: GraphEventTarget,
    callback: () => void,
    phase: EventDeliveryPhase = "normal",
    getDragSignals?: () => readonly AbortSignal[]
  ): void {
    if (!(event instanceof GraphEvent)) throw new TypeError("Expected a graph event");
    const previous = event.delivery;
    event.delivery = {
      target,
      phase,
      canDecide: phase !== "afterDispatch" && (previous?.canDecide ?? true),
      getDragSignals,
    };
    try {
      return callback();
    } finally {
      event.delivery = previous;
    }
  }

  public static dragClaimContext(event: GraphEvent): DragClaimContext | undefined {
    const delivery = event.delivery;
    if (!delivery?.canDecide || delivery.phase === "afterDispatch") return undefined;
    return {
      recipient: delivery.target,
      phase: delivery.phase,
      signals: delivery.getDragSignals?.() ?? [],
    };
  }
}
