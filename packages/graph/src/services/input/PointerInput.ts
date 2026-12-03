import { batch, computed, effect } from "@preact/signals-core";

import { EventedComponent } from "../../components/canvas/EventedComponent/EventedComponent";
import type { TGraphHoverDetail } from "../../components/canvas/EventedComponent/EventedComponent";
import type { Graph } from "../../graph";
import type { GraphHoverEvents } from "../../graphEvents";
import type { CoreComponent } from "../../lib/CoreComponent";
import { ECanDrag } from "../../store/settings";
import type { TGraphSettingsConfig } from "../../store/settings";
import { GRAPH_ROOT_CLASS_NAME } from "../../utils/graphInstance";
import type { CameraPoint } from "../camera/CameraPoint";
import type { GraphEventDispatcher } from "../events/GraphEventDispatcher";

import { PinchSession } from "./PinchSession";
import { PressSession } from "./PressSession";
import { SceneHover, hasHover } from "./SceneHover";
import { holdsMouseButton, watchPointers } from "./pointerStream";

function belongsToGraph(target: EventTarget | null, root: HTMLElement): target is Element {
  return target instanceof Element && target.closest(`.${GRAPH_ROOT_CLASS_NAME}`) === root;
}

function isSceneSurface(path: Iterable<EventTarget>, root: HTMLElement): boolean {
  for (const node of path) {
    if (!(node instanceof Element)) continue;
    if (
      node.matches("button,input,select,textarea,a[href],details > summary:first-of-type,:read-write") ||
      (node instanceof HTMLLabelElement && node.control)
    )
      return false;
    if (node.classList.contains(GRAPH_ROOT_CLASS_NAME)) return node === root;
  }
  return false;
}

function* physicalPath(tree: Document | ShadowRoot, event: PointerEvent): Iterable<Element> {
  const { clientX, clientY } = event;
  let hit = tree.elementFromPoint(clientX, clientY);
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint?.(clientX, clientY);
    if (!inner || inner === hit) break;
    hit = inner;
  }
  while (hit) {
    yield hit;
    const parent = hit.parentNode;
    hit = hit.assignedSlot ?? (parent instanceof ShadowRoot ? parent.host : hit.parentElement);
  }
}

function releasedOnScene(event: PointerEvent, root: HTMLElement): boolean {
  const tree = root.getRootNode();
  const surface = tree instanceof ShadowRoot ? tree : root.ownerDocument;
  // The event path can name a capture owner, including one retargeted through a closed shadow root.
  const path = typeof surface.elementFromPoint === "function" ? physicalPath(surface, event) : event.composedPath();
  return isSceneSurface(path, root);
}

export class PointerInput {
  private controller?: AbortController;
  private readonly activePresses = new Map<number, PressSession>();
  private readonly ignoredContacts = new Set<number>();
  private cancelSurfacePress?: () => void;
  private pinch?: PinchSession;
  private unhandledDown = false;
  private lastClick?: {
    target?: EventedComponent;
    hasLiveTarget: () => boolean;
    type: string;
    x: number;
    y: number;
    time: number;
    policy: TGraphSettingsConfig["clickPolicy"];
  };
  private pendingClick?: { target?: EventedComponent; timer: ReturnType<typeof setTimeout>; deliver: () => void };

  public readonly hover: SceneHover;
  public readonly $hoveredComponent: SceneHover["$hoveredComponent"];

  constructor(
    private readonly graph: Graph,
    private readonly eventDispatcher: GraphEventDispatcher
  ) {
    this.hover = new SceneHover(graph, (previous, next, event) => {
      const camera = graph.getGraphLayer().$.camera;
      batch(() => {
        this.dispatchHover("pointerleave", previous, next === camera ? undefined : next, event);
        this.dispatchHover("pointerout", previous, next === camera ? undefined : next, event);
        this.dispatchHover("pointerenter", next, previous === camera ? undefined : previous, event);
        this.dispatchHover("pointerover", next, previous === camera ? undefined : previous, event);
      });
    });
    this.$hoveredComponent = this.hover.$hoveredComponent;
  }

  /** @internal Only a change of the world-to-canvas transform moves the scene under the pointer. */
  public onCameraMove(handler: () => void): () => void {
    let previous = this.graph.$camera.peek();
    return this.graph.$camera.subscribe((next) => {
      const moved = next.x !== previous.x || next.y !== previous.y || next.scale !== previous.scale;
      previous = next;
      if (moved) handler();
    });
  }

  public forgetComponent(component: EventedComponent): void {
    if (this.lastClick?.target === component) this.lastClick = undefined;
    if (this.pendingClick?.target === component) this.takePendingClick();
    for (const session of this.activePresses.values()) {
      if (this.pinch ? this.pinch.includes(component) : session.snapshot.hit === component)
        this.cancel(session, session.latest, component);
    }
    this.hover.forgetComponent(component);
  }

  /** Reserve a native layer surface until the initiating pointer leaves, ends, or is cancelled. */
  public reserveSurfacePress(down: PointerEvent, layer: AbortSignal, onCancel: () => void): boolean {
    const doc = this.graph.layers.$root?.ownerDocument;
    if (!doc || !this.controller || layer.aborted) return false;
    if (this.cancelSurfacePress || this.activePresses.size) {
      this.ignoredContacts.add(down.pointerId);
      return false;
    }
    const lifetime = new AbortController();
    const finish = (cancelled: boolean) => {
      this.cancelSurfacePress = undefined;
      lifetime.abort();
      if (cancelled) onCancel();
    };
    const cancel = () => finish(true);
    this.cancelSurfacePress = cancel;
    layer.addEventListener("abort", cancel, { signal: lifetime.signal });
    watchPointers(
      doc,
      (sample, event) => {
        if (event?.pointerId !== down.pointerId) return;
        if (sample === "up") finish(false);
        else if (sample === "move") {
          if (!holdsMouseButton(event, down.button)) finish(event.button !== down.button);
        } else if (sample !== "leave" || event.target === doc || event.target === doc.documentElement) cancel();
      },
      lifetime.signal
    );
    return true;
  }

  public attach(root: HTMLElement): void {
    this.detach();
    this.controller = new AbortController();
    const { signal } = this.controller;
    this.hover.attach(signal);
    this.applyTouchPolicy(root, signal);
    this.attachHoverListeners(root, signal);
    this.attachGestures(root, signal);
  }

  private applyTouchPolicy(root: HTMLElement, signal: AbortSignal): void {
    const policy = computed(() => this.graph.rootStore.settings.$settings.value.touchPolicy);
    const stopPolicy = effect(() => {
      if (policy.value === "editor") {
        const previous = root.style.touchAction;
        root.style.touchAction = "none";
        return () => {
          root.style.touchAction = previous;
        };
      }
      return undefined;
    });
    signal.addEventListener("abort", stopPolicy, { once: true });
  }

  private attachHoverListeners(root: HTMLElement, signal: AbortSignal): void {
    signal.addEventListener(
      "abort",
      this.onCameraMove(() => this.hover.cameraMoved()),
      { once: true }
    );
    const acceptsHover = (event: PointerEvent) =>
      !this.cancelSurfacePress &&
      hasHover(event) &&
      !this.ignoredContacts.has(event.pointerId) &&
      (!this.activePresses.size || this.activePresses.has(event.pointerId));
    const hover = (event: PointerEvent) => {
      if (acceptsHover(event) && belongsToGraph(event.target, root)) this.hover.move(event);
    };
    root.addEventListener("pointerenter", hover, { signal });
    root.addEventListener("pointermove", hover, { signal });
    root.addEventListener(
      "pointerleave",
      (event) => {
        if (acceptsHover(event)) this.hover.leave(event);
      },
      { signal }
    );
  }

  private attachGestures(root: HTMLElement, signal: AbortSignal): void {
    root.addEventListener("pointerdown", this.press, { signal });

    watchPointers(
      root.ownerDocument,
      (sample, event) => {
        if (!event) {
          if (sample === "cancel") this.cancelAll();
          return;
        }
        if (sample === "down") {
          // A control or another surface may keep this second down from reaching our root.
          for (const press of this.activePresses.values()) {
            press.clearHold();
            press.clickEligible = false;
          }
          if (this.activePresses.size || this.unhandledDown) this.lastClick = undefined;
          this.unhandledDown = true;
        }
        if (sample === "up" || sample === "cancel" || sample === "down") this.ignoredContacts.delete(event.pointerId);
        const session = this.activePresses.get(event.pointerId);
        if (!session) return;
        if (sample === "move") this.move(session, event);
        else if (sample === "up") this.release(session, event);
        else if (sample === "cancel" || sample === "lostcapture" || sample === "down") this.cancel(session, event);
      },
      signal
    );
  }

  private press = (event: PointerEvent): void => {
    const root = this.graph.layers.$root;
    if (!root || event.defaultPrevented || !isSceneSurface(event.composedPath(), root)) return;
    if (event.button !== 0 && event.button !== 1) return;
    const first = this.activePresses.values().next().value;
    if (this.cancelSurfacePress || (first && !this.canPair(first, event))) {
      this.ignoredContacts.add(event.pointerId);
      return;
    }
    this.unhandledDown = false;
    const session = this.beginPress(event, first?.snapshot.touchPolicy);
    if (!this.current(session)) return;
    if (first) {
      if (this.current(first)) this.startPinch(first, session);
    } else {
      this.waitForHold(session);
    }
  };

  private beginPress(event: PointerEvent, touchPolicy?: TGraphSettingsConfig["touchPolicy"]): PressSession {
    const { point, target: hit } = this.hover.resolveTarget(event);
    const path: EventedComponent[] = [];
    const camera = this.graph.getGraphLayer().$.camera;
    for (let node: CoreComponent | undefined = hit; node && node !== camera; node = node.getParent()) {
      if (node instanceof EventedComponent) path.push(node);
    }
    const settings = this.graph.rootStore.settings.$settings.peek();
    const session = new PressSession(event, {
      start: point,
      hit,
      path,
      dragThreshold: settings.dragThreshold,
      clickTolerance: settings.clickTolerance,
      touchPolicy: touchPolicy ?? settings.touchPolicy,
      selectedAtPress:
        hit && this.graph.rootStore.settings.getCanDrag(event.pointerType) === ECanDrag.ONLY_SELECTED
          ? this.graph.selectionService.$selectedComponents.peek()
          : undefined,
    });
    this.activePresses.set(event.pointerId, session);
    if (hasHover(event)) this.hover.press(event, hit);
    else this.hover.leave();
    if (!this.current(session)) return session;
    const press = this.eventDispatcher.dispatchGesture(path, event, point, {
      type: "press",
      signal: session.pressLifetime.signal,
    });
    session.allowDefaults &&= !press.defaultPrevented && !event.defaultPrevented;
    if (session.allowDefaults && event.button === 1 && this.graph.rootStore.settings.$settings.peek().camera.navigation)
      event.preventDefault();
    return session;
  }

  private waitForHold(session: PressSession): void {
    const { down } = session;
    const { start, path } = session.snapshot;
    if (
      (down.pointerType !== "touch" && down.pointerType !== "pen") ||
      session.phase !== "pressed" ||
      !session.clickEligible
    )
      return;
    session.waitForHold(this.graph.rootStore.settings.getConfigFlag("longPressDuration"), () => {
      if (!this.live(session)) return;
      this.lastClick = undefined;
      this.eventDispatcher.dispatchGesture(path, down, start, "longpress");
    });
  }

  private canPair(first: PressSession, event: PointerEvent): boolean {
    return (
      this.activePresses.size === 1 &&
      first.snapshot.touchPolicy === "editor" &&
      first.down.pointerType === "touch" &&
      event.pointerType === "touch" &&
      first.phase !== "held" &&
      !first.owner &&
      first.defaultDrag !== "component"
    );
  }

  private startPinch(first: PressSession, second: PressSession): void {
    if (first.defaultDrag === "camera") {
      first.defaultDrag = undefined;
      first.dragLifetime.abort();
      // Keep the first finger's implicit capture when the one-finger pan gives it up.
      const target = first.captureTarget;
      if (first.down.isTrusted && target instanceof Element && target.isConnected)
        target.setPointerCapture(first.down.pointerId);
    }
    first.phase = second.phase = "navigation";
    first.clickEligible = second.clickEligible = false;
    this.pinch = new PinchSession(this.graph, this.eventDispatcher, first, second);
    this.deliverPinch("start", second);
  }

  private deliverPinch(phase: "start" | "update" | "end", session: PressSession): void {
    const pinch = this.pinch;
    if (pinch && !pinch.deliver(phase, session.latest) && this.pinch === pinch) this.cancel(session);
  }

  private navigate(session: PressSession, event: PointerEvent): void {
    const previous = session.latest;
    session.latest = event;
    if (event.clientX === previous.clientX && event.clientY === previous.clientY) return;
    if (this.pinch) this.deliverPinch("update", session);
    else if (session.allowDefaults && this.graph.rootStore.settings.$settings.peek().camera.navigation) {
      this.graph.cameraService.move(event.clientX - previous.clientX, event.clientY - previous.clientY);
    }
  }

  private move(session: PressSession, event: PointerEvent): void {
    const { down } = session;
    if (!holdsMouseButton(event, down.button)) {
      if (event.button === down.button) this.release(session, event);
      else this.cancel(session);
      return;
    }
    if (session.phase === "navigation") {
      this.navigate(session, event);
      return;
    }
    session.latest = event;
    const crossing = session.advance(event);
    if (!crossing || !this.live(session)) return;
    this.lastClick = undefined;
    const { start, hit, path, touchPolicy, selectedAtPress } = session.snapshot;
    if (!session.allowDefaults || (event.pointerType === "touch" && touchPolicy === "page")) return;
    const point = this.graph.getPointInCameraSpace(crossing);
    const result = this.eventDispatcher.dispatchGesture(path, crossing, point, {
      start,
      pressEvent: down,
      claim: session.claim,
    });
    if (!this.live(session) || session.phase !== "dragging" || !session.allowDefaults || !session.chooseOwner()) return;
    const { owner } = session;
    const move = { event, crossing, captureTarget: session.captureTarget, hasLiveTarget: session.hasLiveTarget };
    if (owner) {
      this.graph.dragService.startClaimedDrag(
        owner.operation,
        down,
        move,
        start,
        hit,
        session.dragLifetime.signal,
        ...owner.signals
      );
    } else if (!result.defaultPrevented && !(down.button === 0 && down.altKey && down.shiftKey)) {
      session.defaultDrag = this.graph.dragService.startDefaultDrag(
        hit,
        down,
        move,
        start,
        session.dragLifetime.signal,
        selectedAtPress
      );
    }
  }

  private release(session: PressSession, event: PointerEvent): void {
    const root = this.graph.layers.$root;
    if (!root) return;
    const controller = this.controller;
    session.clearHold();
    if (session.phase === "navigation") {
      this.navigate(session, event);
      if (!this.current(session)) return;
      const pinch = this.pinch;
      if (pinch) {
        this.deliverPinch("end", session);
        if (!this.current(session)) return;
        this.pinch = undefined;
        for (const press of this.activePresses.values()) press.allowDefaults &&= pinch.allowCamera;
      }
    }
    if (hasHover(event)) this.hover.releaseAt(event);
    const point = this.graph.getPointInCameraSpace(event);
    const eligible = session.acceptsClick(event) && releasedOnScene(event, root);
    session.phase = "released";
    this.activePresses.delete(event.pointerId);
    const { path, hit } = session.snapshot;
    const release = session.hasLiveTarget()
      ? this.eventDispatcher.dispatchGesture(path, event, point, "release")
      : undefined;
    session.pressLifetime.abort();
    if (!release || !session.hasLiveTarget()) {
      // A release listener may remove the source before the drag executor receives this sample.
      session.dragLifetime.abort();
      this.lastClick = undefined;
      return;
    }
    if (
      controller !== this.controller ||
      release.defaultPrevented ||
      !eligible ||
      this.hover.resolveTarget(point).target !== hit
    ) {
      this.lastClick = undefined;
      return;
    }
    this.activate(session, event, point);
  }

  private activate(session: PressSession, event: PointerEvent, point: CameraPoint): void {
    const { path, hit } = session.snapshot;
    const previous = this.lastClick;
    const time = event.timeStamp;
    const { clickPolicy, doubleClickInterval, doubleClickDistance } = this.graph.rootStore.settings.$settings.peek();
    const twice =
      previous &&
      previous.policy === clickPolicy &&
      previous.target === hit &&
      previous.hasLiveTarget() &&
      previous.type === event.pointerType &&
      time - previous.time <= doubleClickInterval &&
      Math.hypot(event.clientX - previous.x, event.clientY - previous.y) <= doubleClickDistance;
    this.lastClick = twice
      ? undefined
      : {
          target: hit,
          hasLiveTarget: session.hasLiveTarget,
          type: event.pointerType,
          x: event.clientX,
          y: event.clientY,
          time,
          policy: clickPolicy,
        };
    const lifetime = this.controller;
    const isLive = () => this.controller === lifetime && session.hasLiveTarget();
    const single = () => {
      if (isLive()) this.deliverClick(session, event, point, isLive);
    };
    const previousSingle = this.takePendingClick();
    if (!twice && clickPolicy === "exclusive") {
      const timer = setTimeout(() => {
        this.lastClick = undefined;
        this.pendingClick = undefined;
        single();
      }, doubleClickInterval);
      this.pendingClick = { target: hit, timer, deliver: single };
    }
    // An incompatible release confirms the earlier single before the new target takes its turn.
    if (!twice) previousSingle?.();
    if (clickPolicy === "immediate") single();
    if (twice && isLive()) this.eventDispatcher.dispatchGesture(path, event, point, "dblclick");
  }

  private takePendingClick(): (() => void) | undefined {
    const pending = this.pendingClick;
    if (pending) {
      this.pendingClick = undefined;
      clearTimeout(pending.timer);
    }
    return pending?.deliver;
  }

  private deliverClick(session: PressSession, event: PointerEvent, point: CameraPoint, isLive: () => boolean): void {
    const { path, hit } = session.snapshot;
    this.eventDispatcher.dispatchGesture(path, event, point, "click", {
      clickDefault: (click) => {
        if (!isLive()) return;
        for (const node of path) {
          if (node.isInteractive() && node.applyClickDefault(click)) return;
        }
        if (!hit) this.graph.getGraphLayer().$.camera?.handleBackgroundClick();
      },
    });
  }

  private dispatchHover(
    type: keyof GraphHoverEvents,
    target?: EventedComponent,
    relatedTarget?: EventedComponent,
    sourceEvent?: PointerEvent
  ): void {
    if (!target) return;
    const detail: TGraphHoverDetail = {
      target,
      relatedTarget,
      sourceEvent,
      cause: sourceEvent ? "pointer" : "scene",
      pointerPressed: this.activePresses.size > 0,
    };
    this.eventDispatcher.dispatchHover(type, detail);
  }

  /** A caller may cancel during press or dragstart before the selected operation exists. */
  public suppressPendingDrags(): void {
    this.cancelSurfacePress?.();
    for (const session of this.activePresses.values()) session.allowDefaults = false;
  }

  private current(session: PressSession): boolean {
    return this.activePresses.get(session.down.pointerId) === session;
  }

  private live(session: PressSession): boolean {
    if (!this.current(session)) return false;
    if (session.hasLiveTarget()) return true;
    this.cancel(session);
    return false;
  }

  private cancel(session: PressSession, event = session.latest, removing?: EventedComponent): void {
    const pinch = this.pinch;
    if (pinch) {
      this.pinch = undefined;
      session.latest = event;
      for (const contact of this.activePresses.values()) this.cancel(contact);
      pinch.deliver("cancel", event, removing);
      return;
    }
    session.clearHold();
    this.activePresses.delete(session.down.pointerId);
    session.phase = "cancelled";
    session.dragLifetime.abort();
    session.pressLifetime.abort();
    this.lastClick = undefined;
  }

  private cancelAll(): void {
    this.cancelSurfacePress?.();
    this.takePendingClick();
    for (const session of this.activePresses.values()) this.cancel(session);
    this.lastClick = undefined;
    this.ignoredContacts.clear();
    this.unhandledDown = false;
  }

  public detach(): void {
    this.cancelAll();
    this.controller?.abort();
    this.controller = undefined;
  }
}
