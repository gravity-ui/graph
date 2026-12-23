import { signal } from "@preact/signals-core";
import type { ReadonlySignal } from "@preact/signals-core";

import type { Click, Component } from "../../lib/scene/Component";
import type { ComponentConstructor, ComponentDescriptor } from "../../lib/scene/descriptors";
import { SceneStore } from "../../lib/scene/store/SceneStore";
import { HitTest } from "../HitTest";
import { GraphEvent } from "../events/GraphEvent";
import { TagStore } from "../tags/TagStore";

import { ComponentRuntime } from "./ComponentRuntime";
import type { GraphScene } from "./GraphScene";
import type { TSceneLevel } from "./types";

/** Shared services of a scene. Only GraphScene has a camera target, a style sheet and a DOM input pipeline. */
export interface SceneSurface {
  readonly store: SceneStore;
  readonly hitTest: HitTest;
  readonly tags: TagStore;
  readonly $level: ReadonlySignal<TSceneLevel>;
  eventRoot?(): Component | undefined;
  forgetComponent?(view: Component): void;
  bindStyle?: GraphScene["bindStyle"];
  trackTextMeasure?: GraphScene["trackTextMeasure"];
  untrackTextMeasure?: GraphScene["untrackTextMeasure"];
}

const EMPTY = Object.freeze({});
/** A manually driven world-space scene. A renderer can consume store changes without creating Graph or a canvas. */
export class Scene implements SceneSurface {
  public readonly store = new SceneStore();
  public readonly $level = signal<TSceneLevel>("schematic");
  public readonly tags = new TagStore();
  public readonly hitTest = new HitTest(undefined, (a, b) => {
    const x = this.store.get(a.getSceneElementId());
    const y = this.store.get(b.getSceneElementId());
    return x && y ? this.store.compareOrder(y, x) : b.zIndex - a.zIndex || b.renderOrder - a.renderOrder;
  });
  public readonly runtime = new ComponentRuntime(
    () => EMPTY,
    () => undefined,
    this
  );
  private hovered?: Component;
  public mount<C extends ComponentConstructor>(description: ComponentDescriptor<C>): InstanceType<C> {
    return this.runtime.mount(description);
  }
  public flush(): void {
    this.runtime.flush();
    this.hitTest.flush();
  }
  public unmount(view: Component): void {
    this.runtime.unmount(view);
  }
  public forgetComponent(view: Component): void {
    if (this.hovered === view) this.hovered = undefined;
  }
  public pick(x: number, y: number): Component | undefined {
    return this.hitTest
      .testHitBox({ x, y, minX: x, minY: y, maxX: x, maxY: y })
      .find((v) => v.isInteractive() && !v.isTransparentToEvents());
  }
  public move(x: number, y: number): Component | undefined {
    const next = this.pick(x, y),
      previous = this.hovered;
    if (next === previous) return next;
    this.hovered = next;
    previous?.dispatchEvent(
      GraphEvent.create(
        "pointerleave",
        previous,
        { relatedTarget: next, cause: "pointer" as const, pointerPressed: false },
        false
      )
    );
    if (next?.isMounted())
      next.dispatchEvent(
        GraphEvent.create(
          "pointerenter",
          next,
          { relatedTarget: previous, cause: "pointer" as const, pointerPressed: false },
          false
        )
      );
    return this.hovered;
  }
  public click(x: number, y: number): Click | undefined {
    const target = this.pick(x, y);
    if (!target) return undefined;
    const pointer = new PointerEvent("click", {
      clientX: x,
      clientY: y,
      pointerType: "mouse",
      isPrimary: true,
      cancelable: true,
    });
    const event = GraphEvent.create("click", target, {
      event: pointer,
      pointers: [pointer],
      point: { world: { x, y }, canvas: { x, y } },
    });
    for (let v: Component | undefined = target; v && !event.propagationStopped; v = v.getParent()) {
      if (v.isMounted()) v.deliverGesture(event);
    }
    return event;
  }
  public dispose(): void {
    try {
      this.runtime.dispose();
    } finally {
      this.hitTest.destroy();
    }
  }
}
