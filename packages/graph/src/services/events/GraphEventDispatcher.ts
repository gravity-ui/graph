import type { Graph } from "../../graph";
import type {
  EventObserver,
  GraphEventContext,
  GraphEventMap,
  GraphEventName,
  GraphEventOptions,
  GraphEventPhaseOptions,
  GraphEventsDefinitions,
  GraphHoverEvents,
} from "../../graphEvents";
import type { Component, TGraphHoverDetail } from "../../lib/scene/Component";
import type { CameraPoint } from "../camera/CameraPoint";
import { createGestureEvent } from "../input/press";
import type { GestureEvents, GraphClickEvent, RecognizedInput } from "../input/press";

import { GraphEvent } from "./GraphEvent";
import type { DeliveryOptions } from "./GraphEventListeners";
import { GraphEventListeners } from "./GraphEventListeners";

export class GraphEventDispatcher {
  private readonly listeners: GraphEventListeners;

  constructor(private readonly graph: Graph) {
    this.listeners = new GraphEventListeners(graph);
  }

  public on<K extends GraphEventName>(
    type: K,
    listener: EventObserver<GraphEventMap[NoInfer<K>]>,
    options?: GraphEventOptions | boolean
  ): () => void {
    return this.listeners.listen(type, listener, options);
  }

  public off<K extends GraphEventName>(
    type: K,
    listener: EventObserver<GraphEventMap[NoInfer<K>]>,
    options?: GraphEventPhaseOptions | boolean
  ): void {
    this.listeners.remove(type, listener, options);
  }

  public observes(type: GraphEventName): boolean {
    return this.listeners.observes(type);
  }

  public clear(): void {
    this.listeners.clear();
  }

  public emit<K extends keyof GraphEventsDefinitions>(
    type: K,
    fields: GraphEventsDefinitions[NoInfer<K>]
  ): GraphEventMap[K];
  public emit(type: keyof GraphEventsDefinitions, fields: GraphEventsDefinitions[keyof GraphEventsDefinitions]) {
    const hover = type === "pointerenter" || type === "pointerleave" || type === "pointerout" || type === "pointerover";
    const target = hover ? (fields as TGraphHoverDetail).target : this.graph;
    const event = GraphEvent.create(type, target, fields, type !== "scene-state-change");
    this.deliverGraphListeners(event);
    this.listeners.deliver(event, "afterDispatch");
    return event;
  }

  public dispatchHover(type: keyof GraphHoverEvents, detail: TGraphHoverDetail): void {
    const event = GraphEvent.create(type, detail.target, detail);
    this.deliverGraphListeners(event);
    if (!event.defaultPrevented && !event.propagationStopped) detail.target.dispatchEvent(event);
    this.listeners.deliver(event, "afterDispatch");
  }

  public dispatchGesture<Input extends RecognizedInput>(
    path: readonly Component[],
    nativeEvent: PointerEvent,
    point: CameraPoint,
    kind: Input,
    options?: DeliveryOptions & { clickDefault?: (event: GraphClickEvent) => void }
  ): GestureEvents[Input["type"]] {
    const event = createGestureEvent(path[0] ?? this.graph, nativeEvent, point, kind);
    this.listeners.deliver(event, "capture", options);
    for (const component of path) {
      if (event.propagationStopped) break;
      component.deliverGesture(event, options);
    }
    if (!event.propagationStopped) this.listeners.deliver(event, "normal", options);
    this.listeners.deliver(event, "afterDispatch");
    if (event.type === "click" && !event.defaultPrevented) options?.clickDefault?.(event);
    return event as GestureEvents[Input["type"]];
  }

  private deliverGraphListeners(event: GraphEventContext<string>): void {
    this.listeners.deliver(event, "capture");
    if (!event.propagationStopped) this.listeners.deliver(event, "normal");
  }
}
