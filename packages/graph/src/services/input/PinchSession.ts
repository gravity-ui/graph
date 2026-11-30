import type { EventedComponent } from "../../components/canvas/EventedComponent/EventedComponent";
import type { Graph } from "../../graph";
import type { GraphEventTarget } from "../../graphEvents";

import type { PressSession } from "./PressSession";
import { dispatchGesture } from "./press";
import type { GraphPinchEvent } from "./press";

/** One fixed route and two contacts, independent of the geometry underneath the moving fingers. */
export class PinchSession {
  private readonly path: readonly EventedComponent[];
  private readonly level;
  private baseline;
  private previous;
  private closed = false;
  public allowCamera: boolean;

  constructor(
    private readonly graph: Graph,
    private readonly first: PressSession,
    private readonly second: PressSession
  ) {
    const common = first.path.findIndex((node) => node.isInteractive() && second.path.includes(node));
    this.path = common < 0 ? [] : first.path.slice(common);
    this.level = graph.scene.$level.peek();
    this.allowCamera = first.allowDefaults && second.allowDefaults;
    this.baseline = { ...this.geometry(), camera: graph.$camera.peek() };
    this.previous = this.baseline;
  }

  private geometry() {
    const a = this.first.latest;
    const b = this.second.latest;
    const rect = this.graph.getGraphCanvas().getBoundingClientRect();
    return {
      center: { x: (a.clientX + b.clientX) / 2 - rect.left, y: (a.clientY + b.clientY) / 2 - rect.top },
      distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    };
  }

  public includes(component: EventedComponent): boolean {
    return this.path.includes(component);
  }

  /** False when the owner must discard both physical presses. */
  public deliver(phase: GraphPinchEvent["phase"], event: PointerEvent, removing?: EventedComponent): boolean {
    if (this.closed) return true;
    const terminal = phase === "end" || phase === "cancel";
    const liveStart = this.first.livePathStart(this.path, removing);
    if (liveStart && phase !== "cancel") return false;
    const path = liveStart ? this.path.slice(liveStart) : this.path;
    const isCurrent = (recipient: GraphEventTarget) => {
      const from = this.first.livePathStart(path);
      // Once a terminal event starts, finish it on the surviving route even if a listener removes its own target.
      if (terminal)
        return from === 0 || recipient === this.graph || path.findIndex((node) => node === recipient) >= from;
      return !this.closed && from === 0;
    };
    const { center, distance } = this.geometry();
    if (terminal) this.closed = true;
    const notification = dispatchGesture(
      this.graph,
      path,
      event,
      this.graph.cameraService.createCameraPoint(center, "canvas"),
      this.level,
      {
        type: "pinch",
        phase,
        pointers: [this.first.latest, this.second.latest],
        distance,
      },
      { isCurrent }
    );
    if (phase === "cancel") return true;
    if (this.first.livePathStart(path) || (!terminal && this.closed)) return false;
    if (phase === "start" && notification.defaultPrevented) this.allowCamera = false;
    if (phase !== "update" || !this.allowCamera) return true;
    const camera = this.graph.$camera.peek();
    const previousCamera = this.previous.camera;
    // An external pan or zoom changes the world anchor under the previous pair of contacts.
    if (camera.x !== previousCamera.x || camera.y !== previousCamera.y || camera.scale !== previousCamera.scale) {
      this.baseline = { ...this.previous, camera };
    }
    const keepBaseline =
      !notification.defaultPrevented && this.graph.cameraService.applyPinch(this.baseline, center, distance);
    this.previous = { center, distance, camera: this.graph.$camera.peek() };
    if (!keepBaseline) this.baseline = this.previous;
    return true;
  }
}
