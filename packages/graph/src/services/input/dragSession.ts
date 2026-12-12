import { EventedComponent } from "../../components/canvas/EventedComponent/EventedComponent";
import { CursorLayerCursorTypes } from "../../components/canvas/layers/cursorLayer/CursorLayer";
import { Graph } from "../../graph";
import { Emitter } from "../../utils/Emitter";
import { reportListenerError } from "../../utils/eventListener";
import { EVENTS } from "../../utils/types/events";
import { runEach } from "../drag/runEach";

import { getCaptureTarget, holdsMouseButton, watchPointers } from "./pointerStream";

export type DragEvents = {
  [EVENTS.DRAG_START]: (event: PointerEvent) => void;
  [EVENTS.DRAG_UPDATE]: (event: PointerEvent, cause: "pointer" | "scene") => void;
  [EVENTS.DRAG_END]: (event: PointerEvent) => void;
  [EVENTS.DRAG_CANCEL]: (event: PointerEvent, fallbackToEnd: boolean) => void;
  cancel: (fallbackToEnd?: boolean) => void;
};
export type DragEmitter = Emitter<DragEvents>;

/** The dispatched move owns pointer capture and browser defaults. Its first threshold crossing can be coalesced. */
export type DragStartMove = {
  event: PointerEvent;
  crossing: PointerEvent;
  captureTarget?: EventTarget | null;
  /** Scene recognition owns capture loss and can keep the contact across a pan-to-pinch handoff. */
  acquireCapture?: () => (() => void) | undefined;
};

export type DragSessionOptions = {
  stopOnPointerLeave?: boolean;
  graph?: Graph;
  cursor?: CursorLayerCursorTypes;
  component?: EventedComponent;
  autopanning?: boolean;
  /** Programmatic drags may wait for their own first movement. Recognized graph drags start explicitly. */
  startOnMove?: (event: PointerEvent) => boolean;
  initialEvent?: PointerEvent;
  /** A scene drag remains bound to its original models while their views can be reused. */
  hasLiveTargets?: () => boolean;
  /** @internal Signals owned by the layer or the claim. */
  signals?: readonly (AbortSignal | undefined)[];
  /**
   * Blocks browser text selection for the drag session (selectstart + temporary user-select).
   * @default true
   */
  suppressTextSelection?: boolean;
  /** Owner callbacks run before observers on the public drag handle. */
  onStart?: DragEvents[typeof EVENTS.DRAG_START];
  onUpdate?: DragEvents[typeof EVENTS.DRAG_UPDATE];
  /** Runs after listeners and drag resources are released, including for a press below the threshold. */
  onSessionEnd?: (cancelled: boolean) => void;
};

function getDragListenerDocument(node: Document | HTMLDivElement | HTMLCanvasElement): Document {
  return "defaultView" in node ? node : node.ownerDocument;
}

const textSelectionLocks = new WeakMap<HTMLElement, { count: number; previous: string }>();

/** Prevents browser text selection for the duration of a drag gesture. */
function installTextSelectionSuppression(doc: Document, graph?: Graph): () => void {
  const root = graph?.getGraphCanvas() ?? doc.documentElement;
  doc.defaultView?.getSelection()?.removeAllRanges();

  const onSelectStart = (event: Event): void => {
    event.preventDefault();
  };
  doc.addEventListener("selectstart", onSelectStart, { capture: true });

  let lock = textSelectionLocks.get(root);
  if (!lock) {
    lock = { count: 0, previous: root.style.userSelect };
    textSelectionLocks.set(root, lock);
    root.style.userSelect = "none";
  }
  lock.count++;

  return (): void => {
    doc.removeEventListener("selectstart", onSelectStart, { capture: true });
    if (--lock.count === 0) {
      root.style.userSelect = lock.previous;
      textSelectionLocks.delete(root);
    }
  };
}

function capturePointer(
  element: EventTarget | null | undefined,
  event: PointerEvent,
  doc: Document
): Element | undefined {
  if (!(element instanceof Element) || !event.isTrusted || !event.buttons) return undefined;
  if (!element.isConnected || element.ownerDocument !== doc) return undefined;
  element.setPointerCapture(event.pointerId);
  return element;
}

export function createDragSession(surface: Document | HTMLDivElement | HTMLCanvasElement, options: DragSessionOptions) {
  const {
    graph,
    component,
    cursor,
    initialEvent,
    autopanning = Boolean(graph),
    suppressTextSelection = true,
    hasLiveTargets,
  } = options;
  const initialTarget = initialEvent && getCaptureTarget(initialEvent);
  const doc = getDragListenerDocument(surface);
  const camera = autopanning ? graph?.getGraphLayer().$.camera : undefined;
  const controller = new AbortController();
  const emitter = new Emitter<DragEvents>();
  const release: ((cancelled: boolean) => void)[] = [];
  if (options.onSessionEnd) release.push(options.onSessionEnd);
  release.push(
    () => emitter.destroy(),
    () => controller.abort()
  );

  let finished = false;
  let pointerId = initialEvent?.pointerId;
  let captured: Element | undefined;
  let lastEvent: PointerEvent | undefined;

  function finish(event?: PointerEvent, fallbackToEnd = true): void {
    if (finished) return;
    finished = true;
    let cancelled = true;
    const releaseAll = () => runEach(release.reverse(), (dispose) => dispose(cancelled));
    try {
      if (event && hasLiveTargets?.() !== false) {
        cancelled = false;
        if (lastEvent) emitter.emit(EVENTS.DRAG_END, event);
      } else if (lastEvent) {
        emitter.emit(EVENTS.DRAG_CANCEL, lastEvent, fallbackToEnd);
      }
    } catch (error) {
      fail(error, releaseAll);
    }
    releaseAll();
  }

  const cancel = () => finish(undefined, false);

  function fail(error: unknown, cleanup: () => void = cancel): never {
    try {
      cleanup();
    } catch (cleanupError) {
      // Cleanup errors must not mask the original exception.
      reportListenerError(cleanupError);
    }
    throw error;
  }

  function active(): boolean {
    if (!finished && hasLiveTargets?.() === false) cancel();
    return !finished;
  }

  function update(event: PointerEvent, cause: "pointer" | "scene"): void {
    if (!active()) return;
    lastEvent = event;
    try {
      if (cause === "pointer") camera?.setAutoPanPointer(event);
      options.onUpdate?.(event, cause);
    } catch (error) {
      fail(error);
    }
    emitter.emit(EVENTS.DRAG_UPDATE, event, cause);
  }

  // Enabling a resource can synchronously abort the session through a graph subscriber.
  function defer(dispose: () => void): void {
    if (finished) dispose();
    else release.push(dispose);
  }

  function acquire(enable: () => void, disable: () => void): void {
    if (finished) return;
    try {
      enable();
    } finally {
      defer(disable);
    }
  }

  function acquireResources({ event, captureTarget = initialTarget, acquireCapture }: DragStartMove): void {
    if (acquireCapture && event.isTrusted) {
      const releaseCapture = event.buttons && acquireCapture();
      if (!releaseCapture) {
        cancel();
        return;
      }
      defer(releaseCapture);
    } else {
      // Independent native surfaces keep their own element, including inside a closed shadow root.
      const id = event.pointerId;
      const element = capturePointer(captureTarget, event, doc);
      if (element) {
        captured = element;
        defer(() => {
          if (element.hasPointerCapture(id)) element.releasePointerCapture(id);
        });
      }
    }
    if (suppressTextSelection && !finished) {
      defer(installTextSelectionSuppression(doc, graph));
      event.preventDefault();
    }
    if (!graph) return;
    if (cursor) {
      acquire(
        () => graph.lockCursor(cursor),
        () => graph.unlockCursor()
      );
    }
    if (component) {
      acquire(
        () => graph.input.hover.captureEvents(component, event),
        () => graph.input.hover.releaseCapture()
      );
    }
    if (autopanning && !finished) {
      defer(
        graph.input.onCameraMove(() => {
          if (lastEvent) update(lastEvent, "scene");
        })
      );
      acquire(
        () => graph.cameraService.enableAutoPanning(),
        () => graph.cameraService.disableAutoPanning()
      );
    }
  }

  function start(move: DragStartMove): void {
    if (finished || lastEvent) return;
    const { event, crossing } = move;
    try {
      if (options.signals?.some((signal) => signal?.aborted) || !active()) {
        cancel();
        return;
      }
      acquireResources(move);
      if (active()) {
        lastEvent = crossing;
        options.onStart?.(crossing);
      }
    } catch (error) {
      fail(error);
    }

    if (finished) return;
    // An observer cannot veto delivery of the first move to the owner.
    try {
      emitter.emit(EVENTS.DRAG_START, crossing);
    } catch (error) {
      reportListenerError(error);
    }
    update(crossing, "pointer");
    if (crossing.clientX !== event.clientX || crossing.clientY !== event.clientY) update(event, "pointer");
  }

  function onMove(event: PointerEvent): void {
    // A chord can release the initiating button via pointermove while another button stays held.
    if (initialEvent && !holdsMouseButton(event, initialEvent.button)) {
      if (event.button === initialEvent.button) finish(event);
      else cancel();
      return;
    }
    pointerId ??= event.pointerId;
    if (lastEvent) update(event, "pointer");
    else if (options.startOnMove?.(event)) start({ event, crossing: event });
  }

  watchPointers(
    surface,
    (sample, event) => {
      if (finished || (event && pointerId !== undefined && event.pointerId !== pointerId)) return;
      switch (sample) {
        case "move":
          if (event) onMove(event);
          break;
        case "up":
          finish(event);
          break;
        case "lostcapture":
          if (event && captured && !captured.hasPointerCapture(event.pointerId)) cancel();
          break;
        case "leave":
          if (options.stopOnPointerLeave && (event?.target === surface || event?.target === doc.documentElement))
            finish(event);
          break;
        default:
          cancel();
      }
    },
    controller.signal
  );
  for (const signal of options.signals ?? []) {
    signal?.addEventListener("abort", cancel, { signal: controller.signal });
  }
  emitter.on("cancel", (fallbackToEnd = false) => finish(undefined, fallbackToEnd));
  return Object.assign(emitter, { start, signal: controller.signal });
}

export function stopDragListening(emitter: DragEmitter, fallbackToEnd = true) {
  emitter.emit("cancel", fallbackToEnd);
}
