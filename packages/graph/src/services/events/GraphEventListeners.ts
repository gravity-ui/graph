import type {
  EventObserver,
  GraphEventContext,
  GraphEventOptions,
  GraphEventPhaseOptions,
  GraphEventTarget,
} from "../../graphEvents";
import { reportListenerError } from "../../utils/eventListener";

import { GraphEvent } from "./GraphEvent";
import type { EventDeliveryPhase } from "./GraphEvent";

/** @internal Used to avoid constructing unobserved drag snapshots. */
export const observesEvent = Symbol("observesEvent");

export type DeliveryOptions = { rethrow?: boolean; isCurrent?: (target: GraphEventTarget) => boolean };

type EventSubscription = {
  listener: EventObserver<GraphEventContext<string>>;
  once: boolean;
  getDragSignals(): readonly AbortSignal[];
  detach(): void;
  remove(): void;
};

/** Subscriptions owned by one graph or component. */
export class GraphEventListeners {
  private readonly phases = new Map<EventDeliveryPhase, Map<string, Set<EventSubscription>>>();

  constructor(private readonly target: GraphEventTarget) {}

  public listen<E extends GraphEventContext<string>>(
    type: string,
    observer: EventObserver<E>,
    options: GraphEventOptions | boolean = {}
  ): () => void {
    const phase = this.getPhase(options);
    const { once = false, signal } = typeof options === "boolean" ? {} : options;
    if (signal?.aborted) return () => {};
    const byName = this.phases.get(phase) ?? new Map<string, Set<EventSubscription>>();
    const entries = byName.get(type) ?? new Set<EventSubscription>();
    const listener = observer as EventObserver<GraphEventContext<string>>;
    for (const entry of entries) {
      if (entry.listener === listener) return entry.remove;
    }
    let removed = false;
    let dragController: AbortController | undefined;
    const entry: EventSubscription = {
      listener,
      once,
      getDragSignals: () => {
        dragController ??= new AbortController();
        if (removed) dragController.abort();
        return signal ? [dragController.signal, signal] : [dragController.signal];
      },
      detach: () => {
        if (!entries.delete(entry)) return;
        if (!entries.size) byName.delete(type);
        if (!byName.size) this.phases.delete(phase);
        signal?.removeEventListener("abort", entry.remove);
      },
      remove: () => {
        removed = true;
        entry.detach();
        dragController?.abort();
      },
    };
    entries.add(entry);
    byName.set(type, entries);
    this.phases.set(phase, byName);
    signal?.addEventListener("abort", entry.remove, { once: true });
    return entry.remove;
  }

  public remove<E extends GraphEventContext<string>>(
    type: string,
    listener: EventObserver<E>,
    options?: GraphEventPhaseOptions | boolean
  ): void {
    this.phases
      .get(this.getPhase(options))
      ?.get(type)
      ?.forEach((entry) => {
        if (entry.listener === listener) entry.remove();
      });
  }

  public has(type: string): boolean {
    return this.phases.get("normal")?.has(type) ?? false;
  }

  public observes(type: string): boolean {
    return (
      this.has(type) ||
      Boolean(this.phases.get("capture")?.has(type)) ||
      Boolean(this.phases.get("afterDispatch")?.has(type))
    );
  }

  public clear(): void {
    this.phases.forEach((byName) => byName.forEach((entries) => entries.forEach((entry) => entry.remove())));
    this.phases.clear();
  }

  public deliver(event: GraphEventContext<string>, phase: EventDeliveryPhase, options?: DeliveryOptions): void {
    const entries = this.phases.get(phase)?.get(event.type);
    if (!entries?.size) return;
    for (const entry of [...entries]) {
      if (!entries.has(entry)) continue;
      if (options?.isCurrent && !options.isCurrent(this.target)) break;
      if (entry.once) entry.detach();
      GraphEvent.withTarget(
        event,
        this.target,
        () => {
          try {
            if (typeof entry.listener === "function") entry.listener.call(this.target, event);
            else entry.listener.handleEvent(event);
          } catch (error) {
            if (options?.rethrow) throw error;
            reportListenerError(error);
          }
        },
        phase,
        entry.getDragSignals
      );
    }
  }

  private getPhase(options?: GraphEventPhaseOptions | boolean): EventDeliveryPhase {
    if (typeof options === "boolean") return options ? "capture" : "normal";
    if (options?.afterDispatch) {
      if (options.capture) throw new TypeError("capture and afterDispatch cannot be combined");
      return "afterDispatch";
    }
    return options?.capture ? "capture" : "normal";
  }
}
