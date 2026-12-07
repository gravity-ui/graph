import type { GraphEventContext, GraphEventTarget } from "../../graphEvents";

type Delivery = {
  target: GraphEventTarget;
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
    observing = false,
    getDragSignals?: () => readonly AbortSignal[]
  ): void {
    if (!(event instanceof GraphEvent)) throw new TypeError("Expected a graph event");
    const previous = event.delivery;
    event.delivery = { target, canDecide: !observing && (previous?.canDecide ?? true), getDragSignals };
    try {
      return callback();
    } finally {
      event.delivery = previous;
    }
  }

  public static dragClaimSignals(event: GraphEvent): readonly AbortSignal[] | undefined {
    if (!event.delivery?.canDecide) return undefined;
    return event.delivery.getDragSignals?.() ?? [];
  }
}
