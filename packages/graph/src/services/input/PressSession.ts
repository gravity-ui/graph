import type { EventedComponent } from "../../components/canvas/EventedComponent/EventedComponent";
import { GraphComponent } from "../../components/canvas/GraphComponent";
import type { TGraphSettingsConfig } from "../../store/settings";
import type { CameraPoint } from "../camera/CameraPoint";
import type { DragClaimContext } from "../events/GraphEvent";

import { getCaptureTarget } from "./pointerStream";
import type { GraphDragClaim, GraphDragOperation, GraphDragStartEvent, ResolveDragClaimConflict } from "./press";

type Offer = { operation: GraphDragOperation; claim: GraphDragClaim; signals: readonly AbortSignal[] };

const isActiveOffer = ({ signals }: Offer): boolean => !signals.some((signal) => signal.aborted);

type PressSnapshot = {
  readonly start: CameraPoint;
  readonly hit: GraphComponent | undefined;
  readonly path: readonly EventedComponent[];
  readonly dragThreshold: number;
  readonly clickTolerance: number;
  readonly touchPolicy: TGraphSettingsConfig["touchPolicy"];
  /** A delayed click may select the block between this press and its first movement. */
  readonly selectedAtPress?: readonly GraphComponent[];
};

/** A child also loses its identity when its model-owning ancestor is removed or rebound. */
function bindPath(path: readonly EventedComponent[]) {
  const bindings = new Map<GraphComponent, ReturnType<GraphComponent["getEntityBinding"]>>();
  for (const node of path) {
    if (node instanceof GraphComponent) bindings.set(node, node.getEntityBinding());
  }
  return (route: readonly EventedComponent[], removing?: EventedComponent): number => {
    for (let i = route.length - 1; i >= 0; i--) {
      const node = route[i];
      if (
        node === removing ||
        (node instanceof GraphComponent &&
          (!node.isMounted() || node.getEntityBinding() !== bindings.get(node) || !node.isEntityAvailable()))
      )
        return i + 1;
    }
    return 0;
  };
}

/** One physical press, including the original target and route. */
export class PressSession {
  public phase: "pressed" | "held" | "navigation" | "dragging" | "released" | "cancelled" = "pressed";
  public readonly pressLifetime = new AbortController();
  // Camera pan can hand off to pinch while the physical press remains active.
  public readonly dragLifetime = new AbortController();
  public allowDefaults = true;
  public clickEligible = true;
  public owner?: Offer;
  public defaultDrag?: "camera" | "component";
  public latest: PointerEvent;
  public readonly captureTarget: EventTarget | null;
  /** A keyed scene view can survive its backing model, including when the pressed child has no model of its own. */
  public readonly hasLiveTarget: () => boolean;
  public readonly livePathStart: ReturnType<typeof bindPath>;
  private holdTimer?: ReturnType<typeof setTimeout>;
  private readonly offers: Offer[] = [];

  constructor(
    public readonly down: PointerEvent,
    public readonly snapshot: PressSnapshot
  ) {
    this.latest = down;
    this.captureTarget = getCaptureTarget(down);
    const { path } = snapshot;
    const livePathStart = bindPath(path);
    this.livePathStart = livePathStart;
    this.hasLiveTarget = () => livePathStart(path) === 0;
  }

  public waitForHold(duration: number, notify: () => void): void {
    this.holdTimer = setTimeout(() => {
      this.holdTimer = undefined;
      this.phase = "held";
      this.clickEligible = false;
      notify();
    }, duration);
  }

  public clearHold(): void {
    clearTimeout(this.holdTimer);
    this.holdTimer = undefined;
  }

  public distance(event: PointerEvent): number {
    return Math.hypot(event.clientX - this.down.clientX, event.clientY - this.down.clientY);
  }

  /** The first physical sample that crosses the threshold, including an excursion inside a merged move. */
  public advance(event: PointerEvent): PointerEvent | undefined {
    if (this.phase !== "pressed") return undefined;
    const crossing =
      event.getCoalescedEvents?.().find((sample) => this.crossesThreshold(sample)) ??
      (this.crossesThreshold(event) ? event : undefined);
    if (crossing) {
      this.clearHold();
      this.phase = "dragging";
      this.clickEligible = false;
    }
    return crossing;
  }

  private crossesThreshold(sample: PointerEvent): boolean {
    const distance = this.distance(sample);
    if (this.clickEligible && distance > this.snapshot.clickTolerance) {
      this.clickEligible = false;
      this.clearHold();
    }
    return distance > 0 && distance >= this.snapshot.dragThreshold;
  }

  public acceptsClick(up: PointerEvent): boolean {
    return (
      this.phase === "pressed" &&
      this.clickEligible &&
      this.down.button === 0 &&
      this.distance(up) <= this.snapshot.clickTolerance
    );
  }

  public readonly claim = (
    operation: GraphDragOperation,
    { recipient, phase, signals }: DragClaimContext
  ): (() => void) => {
    const cancellation = new AbortController();
    const claim = { owner: operation.owner, claimant: operation.claimant, recipient, phase };
    this.offers.push({ operation, claim, signals: [cancellation.signal, ...signals] });
    return () => cancellation.abort();
  };

  /** An unresolved conflict suppresses the drag, including its default action. */
  public chooseOwner(event: GraphDragStartEvent, resolve?: ResolveDragClaimConflict): boolean {
    let active = this.offers.filter(isActiveOffer);
    let selected: GraphDragClaim | undefined;
    if (resolve && active.length > 1) {
      const result = resolve(
        event,
        active.map(({ claim }) => claim)
      );
      if (result === null) return false;
      selected = result;
      if (selected === undefined) active = active.filter(isActiveOffer);
    }

    if (selected === undefined && active.length < 2) {
      this.owner = active[0];
      return true;
    }

    const winner =
      selected === undefined ? this.closestComponentOffer(active) : active.find(({ claim }) => claim === selected);
    if (winner && isActiveOffer(winner)) {
      this.owner = winner;
      return true;
    }
    console.warn(
      "Conflicting graph drag claims:",
      active
        .map(({ claim }) => claim.owner)
        .sort()
        .join(", ")
    );
    return false;
  }

  private closestComponentOffer(active: readonly Offer[]): Offer | undefined {
    const { path } = this.snapshot;
    // A claim on the graph has no position in the component route.
    if (active.some(({ claim }) => !path.some((node) => node === claim.recipient))) return undefined;
    const closest = path.find((node) => active.some(({ claim }) => claim.recipient === node));
    const offers = active.filter(({ claim }) => claim.recipient === closest);
    return offers.length === 1 ? offers[0] : undefined;
  }
}
