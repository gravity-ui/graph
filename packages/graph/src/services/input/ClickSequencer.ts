import type { EventedComponent } from "../../components/canvas/EventedComponent/EventedComponent";
import type { TGraphSettingsConfig } from "../../store/settings";

type ClickSample = {
  target?: EventedComponent;
  hasLiveTarget: () => boolean;
  pointerType: string;
  x: number;
  y: number;
  time: number;
};

type ClickSettings = Pick<TGraphSettingsConfig, "clickPolicy" | "doubleClickInterval" | "doubleClickDistance">;

export class ClickSequencer {
  private lastClick?: ClickSample & { policy: ClickSettings["clickPolicy"] };
  private pendingClick?: { target?: EventedComponent; timer: ReturnType<typeof setTimeout>; deliver: () => void };

  public activate(
    sample: ClickSample,
    { clickPolicy, doubleClickInterval, doubleClickDistance }: ClickSettings,
    { single, double }: { single: () => void; double: () => void }
  ): void {
    const previous = this.lastClick;
    const twice =
      previous &&
      previous.policy === clickPolicy &&
      previous.target === sample.target &&
      previous.hasLiveTarget() &&
      previous.pointerType === sample.pointerType &&
      sample.time - previous.time <= doubleClickInterval &&
      Math.hypot(sample.x - previous.x, sample.y - previous.y) <= doubleClickDistance;
    this.lastClick = twice ? undefined : { ...sample, policy: clickPolicy };

    const previousSingle = this.takePendingClick();
    if (!twice && clickPolicy === "exclusive") {
      const timer = setTimeout(() => {
        this.lastClick = undefined;
        this.pendingClick = undefined;
        single();
      }, doubleClickInterval);
      this.pendingClick = { target: sample.target, timer, deliver: single };
    }
    // The earlier single's listener can stop the graph and cancel the newly pending click.
    if (!twice) previousSingle?.();
    if (clickPolicy === "immediate") single();
    if (twice) double();
  }

  public breakPairing(): void {
    this.lastClick = undefined;
  }

  public cancelPending(): void {
    this.takePendingClick();
  }

  public forgetComponent(component: EventedComponent): void {
    if (this.lastClick?.target === component) this.breakPairing();
    if (this.pendingClick?.target === component) this.cancelPending();
  }

  private takePendingClick(): (() => void) | undefined {
    const pending = this.pendingClick;
    if (pending) {
      this.pendingClick = undefined;
      clearTimeout(pending.timer);
    }
    return pending?.deliver;
  }
}
