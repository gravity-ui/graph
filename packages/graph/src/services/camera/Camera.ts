import { effect } from "@preact/signals-core";

import { EventedComponent } from "../../components/canvas/EventedComponent/EventedComponent";
import { TGraphLayerContext } from "../../components/canvas/layers/graphLayer/GraphLayer";
import { Component, ESchedulerPriority } from "../../lib";
import { TComponentProps, TComponentState } from "../../lib/Component";
import { ChildDescriptor } from "../../lib/CoreComponent";
import { getXY } from "../../utils/functions";
import { clamp } from "../../utils/functions/clamp";
import { EWheelIntent, isPinchZoomGesture, normalizeWheelDelta } from "../../utils/functions/wheelIntent";
import { GRAPH_ROOT_CLASS_NAME } from "../../utils/graphInstance";
import { EVENTS } from "../../utils/types/events";
import { schedule } from "../../utils/utils/schedule";
import type { DragEmitter, DragStartMove } from "../input/dragSession";
import { createDragSession, stopDragListening } from "../input/dragSession";

import { ICamera } from "./CameraService";

export type TCameraProps = TComponentProps & {
  root?: HTMLElement;
  children: ChildDescriptor[];
};

// Capture reaches the innermost graph even when a closed shadow root hides it from the outer bubble listener.
const wheelRoots = new WeakMap<WheelEvent, HTMLElement>();

function claimWheel(this: HTMLElement, event: WheelEvent): void {
  wheelRoots.set(event, this);
}

function getWheelSurface(event: WheelEvent): Element[] | undefined {
  const elements: Element[] = [];
  for (const element of event.composedPath()) {
    if (element === event.currentTarget) break;
    if (!(element instanceof Element)) continue;
    if (element.matches(`textarea,select,.${GRAPH_ROOT_CLASS_NAME}`)) return undefined;
    elements.push(element);
  }
  return elements;
}

function canScroll(element: Element, panX: number, panY: number): boolean {
  const { overflowX, overflowY } = getComputedStyle(element);
  return (
    (panX !== 0 && (overflowX === "auto" || overflowX === "scroll") && element.scrollWidth > element.clientWidth) ||
    (panY !== 0 && (overflowY === "auto" || overflowY === "scroll") && element.scrollHeight > element.clientHeight)
  );
}

export class Camera extends EventedComponent<TCameraProps, TComponentState, TGraphLayerContext> {
  private camera: ICamera;

  private ownerDocument: Document;

  private autoPanPointer?: PointerEvent;

  private dragEmitter?: DragEmitter;

  private removeAutoPanScheduler?: () => void;

  private unsubscribeCamera?: () => void;

  constructor(props: TCameraProps, parent: Component) {
    super(props, parent);

    this.camera = this.context.camera;
    this.ownerDocument = this.context.ownerDocument;

    this.addWheelListener();

    const { graph } = this.context;
    this.unsubscribeCamera = effect(() => {
      const { navigation } = graph.rootStore.settings.$settings.value.camera;
      if (!navigation && this.dragEmitter) stopDragListening(this.dragEmitter);

      const { autoPanningEnabled } = graph.$camera.value;
      if (!autoPanningEnabled) this.autoPanPointer = undefined;
      if (autoPanningEnabled && navigation) this.startAutoPanning();
      else this.stopAutoPanning();
    });
  }

  /** @internal Default action of activation on the canvas background. */
  public handleBackgroundClick(): void {
    this.context.graph.api.unsetSelection();
  }

  protected setRoot() {
    this.setContext({
      root: this.props.root,
    });
    this.addWheelListener(this.props.root);
  }

  protected addWheelListener(root = this.props.root) {
    root?.addEventListener("wheel", claimWheel, { capture: true, passive: true });
    root?.addEventListener("wheel", this.handleWheelEvent, { passive: false });
  }

  private removeWheelListener(root = this.props.root) {
    root?.removeEventListener("wheel", claimWheel, true);
    root?.removeEventListener("wheel", this.handleWheelEvent);
  }

  protected propsChanged(nextProps: TCameraProps) {
    if (this.props.root !== nextProps.root) {
      this.removeWheelListener();
      this.addWheelListener(nextProps.root);
    }
    super.propsChanged(nextProps);
  }

  protected unmount() {
    if (this.dragEmitter) stopDragListening(this.dragEmitter);
    super.unmount();

    this.stopAutoPanning();
    this.removeWheelListener();
    this.unsubscribeCamera?.();
  }

  private startAutoPanning(): void {
    if (this.removeAutoPanScheduler) {
      return; // Already running
    }

    // Start scheduler to check and perform auto-panning at ~60fps
    this.removeAutoPanScheduler = schedule(
      () => {
        this.performAutoPan();
      },
      {
        priority: ESchedulerPriority.HIGH,
        frameInterval: 1, // Execute every frame
      }
    );
  }

  private stopAutoPanning(): void {
    if (this.removeAutoPanScheduler) {
      this.removeAutoPanScheduler();
      this.removeAutoPanScheduler = undefined;
    }
  }

  /** @internal Auto-pan follows the pointer that owns the drag, including touch and out-of-root moves. */
  public setAutoPanPointer(event: PointerEvent): void {
    this.autoPanPointer = event;
  }

  private performAutoPan(): void {
    const pointer = this.autoPanPointer ?? this.context.graph.input.hover.pointerPosition;
    if (!pointer || !this.props.root) {
      return;
    }

    const rect = this.props.root.getBoundingClientRect();
    const pointerX = pointer.clientX - rect.left;
    const pointerY = pointer.clientY - rect.top;

    const cameraState = this.camera.getCameraState();
    const insets = cameraState.viewportInsets;

    const { threshold, speed } = this.context.graph.rootStore.settings.$settings.peek().camera.autoPan;

    // Calculate effective viewport bounds (accounting for insets)
    const viewportLeft = insets.left;
    const viewportRight = cameraState.width - insets.right;
    const viewportTop = insets.top;
    const viewportBottom = cameraState.height - insets.bottom;

    let deltaX = 0;
    let deltaY = 0;

    // Check left edge - move camera right to show more content on the left
    if (pointerX < viewportLeft + threshold && pointerX >= viewportLeft) {
      const ratio = 1 - (pointerX - viewportLeft) / threshold;
      deltaX = speed * ratio;
    }
    // Check right edge - move camera left to show more content on the right
    else if (pointerX > viewportRight - threshold && pointerX <= viewportRight) {
      const ratio = 1 - (viewportRight - pointerX) / threshold;
      deltaX = -speed * ratio;
    }

    // Check top edge - move camera down to show more content on the top
    if (pointerY < viewportTop + threshold && pointerY >= viewportTop) {
      const ratio = 1 - (pointerY - viewportTop) / threshold;
      deltaY = speed * ratio;
    }
    // Check bottom edge - move camera up to show more content on the bottom
    else if (pointerY > viewportBottom - threshold && pointerY <= viewportBottom) {
      const ratio = 1 - (viewportBottom - pointerY) / threshold;
      deltaY = -speed * ratio;
    }

    // Apply camera movement if needed
    if (deltaX !== 0 || deltaY !== 0) {
      this.camera.move(deltaX, deltaY);
    }
  }

  /** @internal Pan by the pointer displacement in CSS pixels, including the threshold-crossing move. */
  public startPan(
    hit: EventedComponent | undefined,
    down: PointerEvent,
    move: DragStartMove,
    signal: AbortSignal
  ): void {
    if (this.dragEmitter) stopDragListening(this.dragEmitter);
    let previous = down;
    const session = createDragSession(this.ownerDocument, {
      graph: this.context.graph,
      initialEvent: down,
      component: hit ?? this,
      autopanning: false,
      cursor: "grabbing",
      signals: [signal],
      onSessionEnd: () => {
        this.dragEmitter = undefined;
      },
    });
    this.dragEmitter = session.on(EVENTS.DRAG_UPDATE, (event) => {
      this.camera.move(event.clientX - previous.clientX, event.clientY - previous.clientY);
      previous = event;
    });
    session.start(move);
  }

  private handleZoom(event: WheelEvent, speed: number): void {
    const xy = getXY(this.context.canvas, event);

    /**
     * Speed of wheel/trackpad pinch
     *
     * The zoom event from the trackpad pass the deltaY as a floating number, which can be less than +1/-1.
     * If the delta is less than 1, it causes the zoom speed to slow down.
     * Therefore, we have to round the value of deltaY to 1 if it is less than or equal to 1.
     */
    const pinchSpeed = Math.sign(event.deltaY) * clamp(Math.abs(event.deltaY), 1, 20);

    const dScale = speed * pinchSpeed;

    const cameraScale = this.camera.getCameraScale();

    // Apply the delta in log-scale space. This keeps the zoom speed relative to the
    // current scale while making equal zoom-in and zoom-out steps reciprocal.
    const nextScale = cameraScale * Math.exp(-dScale);
    this.camera.zoom(xy[0], xy[1], nextScale);
  }

  /**
   * Routes a native wheel sample using the camera wheel settings.
   */
  private handleWheelEvent = (event: WheelEvent) => {
    if (wheelRoots.get(event) !== event.currentTarget || event.defaultPrevented) return;
    const settings = this.context.graph.rootStore.settings;
    const { navigation, wheel } = settings.$settings.peek().camera;
    if (!navigation) return;

    const surface = getWheelSurface(event);
    if (!surface) return;

    const intent = settings.wheelIntentFromEvent(event);
    if (intent === EWheelIntent.PassThrough) return;
    if (intent === EWheelIntent.Pan) {
      const { deltaMode, deltaX, deltaY } = event;
      const swapAxes = event.shiftKey && Math.abs(deltaY) > 0.001;
      const panX = swapAxes ? deltaY : deltaX;
      const panY = swapAxes ? deltaX : deltaY;
      if (!panX && !panY) return;
      if (!event.ctrlKey && !event.metaKey && surface.some((element) => canScroll(element, panX, panY))) return;
      const { width, height } = this.camera.getCameraState();
      this.moveWithEdges(
        -normalizeWheelDelta(panX, deltaMode, width) * wheel.panSpeed,
        -normalizeWheelDelta(panY, deltaMode, height) * wheel.panSpeed
      );
    } else {
      if (!event.deltaY) return;
      const acceleration = isPinchZoomGesture(event) ? wheel.pinchZoomSpeed : 1;
      this.handleZoom(event, wheel.zoomStep * wheel.zoomSpeed * acceleration);
    }
    event.stopPropagation();
    event.preventDefault();
  };

  protected moveWithEdges(deltaX: number, deltaY: number) {
    const uR = this.context.graph.api.getUsableRect();
    const cameraState = this.camera.getCameraState();

    const gapX = cameraState.relativeWidth;
    const gapY = cameraState.relativeHeight;

    const moveToRight = deltaX > 0;
    const moveToLeft = deltaX < 0;
    const moveToTop = deltaY > 0;
    const moveToBottop = deltaY < 0;

    if (moveToRight && uR.x - gapX > cameraState.relativeX * -1) {
      deltaX = 0;
    } // left
    if (moveToLeft && uR.x + uR.width + gapX < cameraState.relativeX * -1 + cameraState.relativeWidth) {
      deltaX = 0;
    } // right
    if (moveToTop && uR.y - gapY > cameraState.relativeY * -1) {
      deltaY = 0;
    } // top
    if (moveToBottop && uR.y + uR.height + gapY < cameraState.relativeY * -1 + cameraState.relativeHeight) {
      deltaY = 0;
    } // bottom

    this.camera.move(deltaX, deltaY);
  }

  public render() {
    this.context.layer.resetTransform();
  }

  public updateChildren() {
    return this.props.children;
  }
}
