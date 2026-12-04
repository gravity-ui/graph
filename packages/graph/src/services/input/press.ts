import type { EventedComponent } from "../../components/canvas/EventedComponent/EventedComponent";
import type { Graph } from "../../graph";
import type { GraphEventContext } from "../../graphEvents";
import type { CameraPoint } from "../camera/CameraPoint";
import type { DragOperationOptions } from "../drag";
import { GraphEvent } from "../events/GraphEvent";

interface GraphInputEvent extends GraphEventContext<string> {
  readonly event: PointerEvent;
  readonly pointers: readonly PointerEvent[];
  readonly point: CameraPoint;
}

export interface GraphPressEvent extends GraphInputEvent {
  readonly type: "press";
  /** Ends on release or cancellation of this physical press, including graph detachment. */
  readonly signal: AbortSignal;
}

type PointerDragCallback = (event: PointerEvent, world: [number, number]) => void;

export type GraphDragOperation = Pick<
  DragOperationOptions,
  "cursor" | "autopanning" | "component" | "suppressTextSelection"
> & {
  owner: string;
  start?: PointerDragCallback;
  move?: (event: PointerEvent, world: [number, number], cause: "pointer" | "scene") => void;
  end?: PointerDragCallback;
  cancel?: PointerDragCallback;
};

export interface GraphDragStartEvent extends GraphInputEvent {
  readonly type: "dragstart";
  readonly start: CameraPoint;
  readonly pressEvent: PointerEvent;
  /** Offer one operation during dispatch. The returned function withdraws or cancels it. */
  claim(operation: GraphDragOperation): () => void;
}

export interface GraphReleaseEvent extends GraphInputEvent {
  readonly type: "release";
}

export interface GraphClickEvent extends GraphInputEvent {
  readonly type: "click";
}

export interface GraphPinchEvent extends GraphInputEvent {
  readonly type: "pinch";
  readonly phase: "start" | "update" | "end" | "cancel";
  /** Participating contacts in down order. The event point is their midpoint. */
  readonly pointers: readonly [PointerEvent, PointerEvent];
  /** Separation in CSS pixels. */
  readonly distance: number;
}

export type GestureEvents = {
  press: GraphPressEvent;
  release: GraphReleaseEvent;
  click: GraphClickEvent;
  dblclick: GraphInputEvent & { readonly type: "dblclick" };
  dragstart: GraphDragStartEvent;
  longpress: GraphInputEvent & { readonly type: "longpress" };
  pinch: GraphPinchEvent;
};
export type GestureName = keyof GestureEvents;

type DragStart = {
  type: "dragstart";
  start: CameraPoint;
  pressEvent: PointerEvent;
  claim(operation: GraphDragOperation, subscriberSignals: readonly AbortSignal[]): () => void;
};

export type RecognizedInput =
  | { type: "release" | "click" | "dblclick" | "longpress" }
  | Pick<GraphPressEvent, "type" | "signal">
  | DragStart
  | Pick<GraphPinchEvent, "type" | "phase" | "distance" | "pointers">;

export function createGestureEvent(
  target: Graph | EventedComponent,
  event: PointerEvent,
  point: CameraPoint,
  kind: RecognizedInput
): GestureEvents[GestureName] {
  if (kind.type === "press") {
    return GraphEvent.create(kind.type, target, { event, point, pointers: [event], signal: kind.signal });
  }
  if (kind.type === "pinch") return GraphEvent.create(kind.type, target, { event, point, ...kind });
  if (kind.type !== "dragstart") return GraphEvent.create(kind.type, target, { event, point, pointers: [event] });

  const drag = GraphEvent.create(kind.type, target, {
    event,
    point,
    pointers: [event],
    start: kind.start,
    pressEvent: kind.pressEvent,
  });
  return Object.assign(drag, {
    claim(operation: GraphDragOperation) {
      const signals = GraphEvent.dragClaimSignals(drag);
      if (signals) return kind.claim(operation, signals);
      console.warn("dragstart.claim() must be called during event delivery:", operation.owner);
      return () => {};
    },
  });
}
