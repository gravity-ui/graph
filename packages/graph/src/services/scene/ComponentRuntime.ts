import { sameComponentInputs } from "../../components/canvas/scene/utils/sceneEquality";
import type { ScenePlacement } from "../../lib/ScenePlacement";
import type { TTileRect } from "../../lib/culling/TileIndex";
import { reportDuplicateKeys } from "../../lib/descriptors";
import type { ChildInputs, Component, ComponentProps, TComponentState } from "../../lib/scene/Component";
import { construct } from "../../lib/scene/construction";
import type { ChildDescriptor, ComponentConstructor, ComponentDescriptor } from "../../lib/scene/descriptors";
import {
  accept,
  commitInputs,
  identity,
  mounted,
  placement,
  prepare,
  refreshEnvironment,
  update,
} from "../../lib/scene/lifecycle";

import { DeferredViews } from "./DeferredViews";
import type { SceneSurface } from "./Scene";
import { connect, disconnect } from "./lifetime";

type Queue = Array<Component | undefined>;
type Ref = ChildDescriptor["options"]["ref"];
const SMALL = 12;

function slotOf(view: Component): ScenePlacement {
  const slot = view[placement];
  return slot;
}

function keyOf(d: ChildDescriptor, i: number): string {
  return String(d.options.key ?? `${d.klass.name}|${i}|defaultKey`);
}

function setRef(parent: Component | undefined, view: Component, ref: Ref): void {
  const slot = slotOf(view);
  if (slot.ref === ref) return;
  if (typeof ref === "function") Reflect.apply(ref, undefined, [view]);
  if (parent) {
    if (typeof slot.ref === "string" && parent.$[slot.ref] === view) delete parent.$[slot.ref];
    if (typeof ref === "string") parent.$[ref] = view;
  }
  slot.ref = ref;
}

/** One pass per graph frame. Endpoint consumers have their own phase after all producers. */
export class ComponentRuntime {
  public deferredViews?: DeferredViews;
  public get presentation(): DeferredViews {
    return (this.deferredViews ??= new DeferredViews(this.viewport));
  }
  private readonly producers: Queue[] = [];
  private readonly consumers: Queue[] = [];
  private readonly roots = new Set<Component>();
  private environmentSeen?: Record<string, unknown>;
  private readonly finishing: Component[] = [];
  // null means the initial subtree is still awaiting its first successful pass.
  private updates?: Map<Component, ChildInputs<TComponentState, ComponentProps> | null>;
  public afterChildren(view: Component, previous: ChildInputs<TComponentState, ComponentProps> | null): void {
    const updates = (this.updates ??= new Map());
    if (!updates.has(view)) {
      updates.set(view, previous);
      this.finishing.push(view);
    }
  }
  private frame = 0;
  private running = false;
  private releaseErrors?: unknown[];
  private notifying = false;
  private deferred?: { view: Component; run: () => void }[];

  public get inCallback(): boolean {
    return this.running && this.notifying;
  }

  /** Writes from public change observers must not leak into a later depth of the active pass. */
  public notify(callback: () => void): void {
    const nested = this.notifying;
    this.notifying = true;
    try {
      return callback();
    } finally {
      this.notifying = nested;
    }
  }

  /** Publishing a change may synchronously mutate even the current model. Finish the pass first. */
  public publish(view: Component, run: () => void): void {
    if (this.running) this.defer(view, run);
    else run();
  }

  public defer(view: Component, run: () => void): void {
    (this.deferred ??= []).push({ view, run });
  }

  constructor(
    private readonly environment: () => Record<string, unknown>,
    public readonly viewport: () => TTileRect | undefined,
    public readonly scene: SceneSurface
  ) {}

  public mount<C extends ComponentConstructor>(
    descriptor: ComponentDescriptor<C>,
    context?: Record<string, unknown>
  ): InstanceType<C> {
    const view = this.bind(descriptor, context ?? this.environment(), 0);
    if (!slotOf(view).unmounted) {
      if (!context) slotOf(view).defaultContext = true;
      this.roots.add(view);
    }
    return view as InstanceType<C>;
  }

  /** Models already index and dispose their roots. Do not retain another registry here. */
  public bind(descriptor: ChildDescriptor, context: Record<string, unknown>, index: number): Component {
    const view = construct(descriptor, undefined, this, context);
    slotOf(view).renderOrder = index;
    try {
      setRef(undefined, view, descriptor.options.ref);
      this.enqueue(view);
      return view;
    } catch (error) {
      this.unmount(view);
      throw error;
    }
  }

  public refresh(view: Component, context: Record<string, unknown>): void {
    if (sameComponentInputs(view.context, context)) return;
    // A changed layer environment is rare. Refresh all mounted descendants once,
    // without recursing through the user API or observing children on every frame.
    const pending = [view];
    while (pending.length) {
      const item = pending.pop();
      if (!item || slotOf(item).unmounted) continue;
      const previous = item.context;
      item.context = context;
      item[refreshEnvironment](previous);
      for (const child of item.getChildComponents()) pending.push(child);
    }
  }
  public updateRoot(view: Component, descriptor: ChildDescriptor, index: number): void {
    const slot = slotOf(view);
    if (slot.renderOrder !== index) {
      slot.renderOrder = index;
      this.enqueue(view);
    }
    setRef(undefined, view, descriptor.options.ref);
    view[accept](descriptor.props, descriptor);
  }

  private queue(slot: ScenePlacement): Queue {
    const phase = slot.connection ? this.consumers : this.producers;
    return (phase[slot.depth] ??= []);
  }
  public enqueue(view: Component): void {
    const slot = slotOf(view);
    if (slot.unmounted || slot.slot !== -1) return;
    const queue = this.queue(slot);
    slot.slot = queue.length;
    queue.push(view);
  }
  public cancel(view: Component): void {
    const slot = slotOf(view);
    if (slot.slot < 0) return;
    this.queue(slot)[slot.slot] = undefined;
    slot.slot = -1;
  }
  public flush(prepareLayers?: () => void): void {
    if (this.running) return;
    this.running = true;
    ++this.frame;
    let failures: unknown[] | undefined;
    try {
      if (this.roots.size) {
        const env = this.environment();
        if (this.environmentSeen !== env) {
          this.environmentSeen = env;
          for (const root of this.roots) if (slotOf(root).defaultContext) this.refresh(root, env);
        }
      }
      this.deferredViews?.reveal(this.scene.$level.peek(), this.viewport());
      if (prepareLayers) {
        this.drain(this.producers);
        prepareLayers();
      }
      this.drain(this.producers);
      this.drain(this.consumers);
      this.finish(0);
    } catch (error) {
      failures = [error];
    } finally {
      this.deferredViews?.commit();
      this.running = false;
      if (this.releaseErrors) {
        (failures ??= []).push(...this.releaseErrors);
        this.releaseErrors = undefined;
      }
      const deferred = this.deferred;
      this.deferred = undefined;
      if (deferred) {
        for (const { view, run } of deferred) {
          if (slotOf(view).unmounted) continue;
          try {
            run();
          } catch (error) {
            (failures ??= []).push(error);
          }
        }
      }
    }
    if (failures) {
      for (const extra of failures.slice(1)) console.error("Additional component update failed", extra);
      throw failures[0];
    }
  }

  private drain(buckets: Queue[]): void {
    for (let depth = 0; depth < buckets.length; depth++) {
      const q = buckets[depth];
      if (!q?.length) continue;
      let kept = 0;
      let i = 0;
      try {
        for (; i < q.length; i++) {
          const view = q[i];
          if (!view) continue;
          q[i] = undefined;
          const slot = slotOf(view);
          if (slot.applied === this.frame) {
            q[kept] = view;
            slot.slot = kept++;
            continue;
          }
          slot.slot = -1;
          this.apply(view, slot);
        }
      } finally {
        for (let j = i + 1; j < q.length; j++) {
          const view = q[j];
          if (!view) continue;
          q[kept] = view;
          slotOf(view).slot = kept++;
        }
        q.length = kept;
      }
    }
  }

  private apply(view: Component, slot: ScenePlacement): void {
    if (slot.unmounted || slot.updating) return;
    const first = slot.applied === -1;
    slot.applied = this.frame;
    slot.updating = true;
    try {
      const prev = { state: view.state, props: view.props, model: view.model };
      let changed = view[commitInputs]();
      if (first && !slot.unmounted) {
        connect(view, slot);
        changed = view[commitInputs]() || changed;
        this.cancel(view);
      }
      if (!slot.unmounted) view[prepare](prev, first, changed);
      if (first && !slot.unmounted && view[mounted](false)) this.afterChildren(view, null);
    } catch (error) {
      if (first) {
        slot.applied = -1;
        this.enqueue(view);
      }
      throw error;
    } finally {
      slot.updating = false;
    }
  }

  private finish(start: number): void {
    while (this.finishing.length > start) {
      const view = this.finishing.pop();
      if (!view) continue;
      const previous = this.updates?.get(view);
      if (previous === undefined) continue;
      this.updates?.delete(view);
      if (slotOf(view).unmounted) continue;
      if (previous) view[update](previous);
      else view[mounted](true);
    }
  }

  /** Isolated export preparation, including only this owner's queued descendants. */
  public applyNow(view: Component, passes: number): void {
    const process = (item: Component): boolean => {
      const slot = slotOf(item);
      if (slot.unmounted || slot.updating) return false;
      let applied = false;
      if (slot.slot >= 0) {
        this.cancel(item);
        this.apply(item, slot);
        applied = true;
      }
      if (slot.owned) for (const child of slot.owned) if (process(child)) applied = true;
      return applied;
    };
    const start = this.finishing.length;
    for (let i = 0; i < passes && process(view); i++) this.finish(start);
  }

  public reconcile(parent: Component, next: readonly ChildDescriptor[]): void {
    const owner = slotOf(parent);
    const previous = owner.owned;
    if (!previous && !next.length) return;
    if (previous && this.matches(parent, previous, next)) {
      this.validate(previous, next);
      this.refs(parent, previous, next);
      if (!owner.unmounted) this.deliver(previous, next);
      return;
    }
    this.replaceChildren(parent, previous, next);
  }

  private replaceChildren(
    parent: Component,
    previous: Component[] | undefined,
    next: readonly ChildDescriptor[]
  ): void {
    const owner = slotOf(parent);
    const keys = new Array<string>(next.length);
    const ordered = this.matchChildren(parent, previous, next, keys);
    if (!ordered) return;

    let created: Component[] | undefined;
    let committed = false;
    try {
      for (let i = 0; i < next.length; i++) {
        if (ordered[i]) continue;
        const d = next[i];
        const model = keys[i][0] === "m";
        const child = construct(d, parent, this);
        if (previous) (created ??= []).push(child);
        const slot = slotOf(child);
        slot.key = keyOf(d, i);
        slot.model = model;
        ordered[i] = child;
        if (owner.unmounted) return;
      }
      this.validate(ordered, next);
      this.refs(parent, ordered, next);
      if (owner.unmounted) return;
      this.install(owner, previous, ordered);
      committed = true;
      if (previous && !owner.unmounted) this.deliver(ordered, next);
    } finally {
      if (!committed) {
        const discard = previous ? created : ordered;
        if (discard) for (const child of discard) if (child) this.unmount(child);
      }
    }
  }

  private matches(parent: Component, previous: Component[], next: readonly ChildDescriptor[]): boolean {
    if (previous.length !== next.length) return false;
    for (let i = 0; i < next.length; i++) {
      const d = next[i],
        child = previous[i],
        slot = slotOf(child);
      if (slot.unmounted || child.constructor !== d.klass || slot.key !== keyOf(d, i)) return false;
      const bound = parent[identity](d);
      if (slot.model ? bound !== child : bound !== null) return false;
    }
    return true;
  }

  /** Ports and local keys have separate namespaces. Only large structural edits need a temporary index. */
  private matchChildren(
    parent: Component,
    previous: Component[] | undefined,
    next: readonly ChildDescriptor[],
    keys: string[]
  ): Component[] | undefined {
    const ordered = new Array<Component>(next.length);
    const seen = next.length > SMALL ? new Set<string>() : undefined;
    let local: Map<string, Component> | undefined;
    for (let i = 0; i < next.length; i++) {
      const d = next[i],
        key = keyOf(d, i);
      const model = parent[identity](d);
      const address = (keys[i] = (model === null ? "l" : "m") + key);
      if (seen ? seen.has(address) : keys.indexOf(address) !== i) {
        reportDuplicateKeys(parent, [key, key]);
        return undefined;
      }
      seen?.add(address);
      let child = model;
      if (model === null && previous) {
        if (!local && previous.length > SMALL) local = localIndex(previous);
        child = local ? local.get(key) : previous.find((v) => !slotOf(v).model && slotOf(v).key === key);
      }
      if (!child || child.constructor !== d.klass) continue;
      const slot = slotOf(child);
      if (slot.parent === parent && !slot.unmounted && slot.key === key) ordered[i] = child;
    }
    return ordered;
  }

  private install(owner: ScenePlacement, previous: Component[] | undefined, ordered: Component[]): void {
    // Publish the new list before retiring children. Self-removal never mutates
    // the array being traversed and teardown sees only the retained replacements.
    owner.owned = ordered.length ? ordered : undefined;
    if (previous) {
      for (const child of ordered) slotOf(child).retained = true;
      try {
        for (const child of previous) if (!slotOf(child).retained) this.unmount(child);
      } finally {
        for (const child of ordered) slotOf(child).retained = false;
      }
    }
    if (owner.unmounted) {
      for (const child of ordered) this.unmount(child);
      return;
    }
    let pruned = false;
    for (let i = 0; i < ordered.length; i++) {
      const child = ordered[i],
        slot = slotOf(child);
      if (slot.unmounted) {
        // A newly created child can retire itself from its ref, before install.
        if (!pruned && owner.owned) {
          // A retiring sibling may already have removed another item during teardown.
          pruned = true;
          const live = owner.owned.filter((item) => !slotOf(item).unmounted);
          owner.owned = live.length ? live : undefined;
        }
        continue;
      }
      if (slot.applied === -1 || slot.renderOrder !== i) {
        slot.renderOrder = i;
        this.enqueue(child);
      }
    }
  }

  private validate(views: Component[], next: readonly ChildDescriptor[]) {
    for (let i = 0; i < views.length; i++) views[i].validateProps?.(next[i].props ?? {});
  }

  private deliver(views: Component[], next: readonly ChildDescriptor[]): void {
    for (let i = 0; i < views.length; i++) {
      const slot = slotOf(views[i]);
      // Even an unprepared sibling can have a newer description after a failed frame.
      if (!slot.unmounted) views[i][accept](next[i].props, next[i]);
    }
  }

  private refs(parent: Component, views: Component[], next: readonly ChildDescriptor[]): void {
    for (let i = 0; i < views.length; i++) {
      if (slotOf(views[i]).unmounted) continue;
      const ref = next[i].options.ref;
      if (typeof ref === "function" && slotOf(views[i]).ref !== ref) {
        this.notify(() => Reflect.apply(ref, undefined, [views[i]]));
        if (slotOf(parent).unmounted) return;
      }
    }
    for (let i = 0; i < views.length; i++) {
      if (slotOf(views[i]).unmounted) continue;
      const ref = next[i].options.ref;
      if (slotOf(views[i]).ref === ref) continue;
      if (typeof ref === "function") {
        setRef(parent, views[i], undefined);
        slotOf(views[i]).ref = ref;
      } else setRef(parent, views[i], ref);
    }
  }

  private collecting = false;

  /** Component hooks cannot interrupt disposal of other layers, models, or the renderer. */
  public releaseBatch(release: () => void): void {
    if (this.collecting || this.running) {
      release();
      return;
    }
    this.collecting = true;
    try {
      release();
    } catch (error) {
      (this.releaseErrors ??= []).push(error);
    }
    this.collecting = false;
    const errors = this.releaseErrors;
    this.releaseErrors = undefined;
    if (errors) {
      for (const extra of errors.slice(1)) console.error("Additional component teardown failed", extra);
      throw errors[0];
    }
  }

  public unmount(view: Component): void {
    const slot = slotOf(view);
    if (!slot || slot.runtime !== this || slot.unmounted) return;
    slot.unmounted = true;
    this.deferredViews?.remove(view);
    try {
      try {
        this.release(view);
      } finally {
        disconnect(view, slot);
      }
    } catch (error) {
      // Finish the structural change and detach siblings before surfacing a listener's exception.
      if (!this.running && !this.collecting) throw error;
      (this.releaseErrors ??= []).push(error);
    }
  }
  private release(view: Component): void {
    const slot = slotOf(view);
    this.cancel(view);
    if (!slot.parent) this.roots.delete(view);
    else {
      const owner = slotOf(slot.parent);
      const index = owner.owned?.indexOf(view) ?? -1;
      if (index >= 0 && owner.owned) {
        // Preserve the array currently paired with the owner's descriptions.
        const live = owner.owned.slice();
        live.splice(index, 1);
        owner.owned = live.length ? live : undefined;
      }
    }
    if (this.updates?.delete(view)) {
      const i = this.finishing.indexOf(view);
      if (i >= 0) this.finishing.splice(i, 1);
    }
    setRef(slot.parent, view, undefined);
    const children = slot.owned;
    slot.owned = undefined;
    if (children) this.unmountAll(children);
  }
  public dispose(): void {
    try {
      this.unmountAll(this.roots);
    } finally {
      this.deferredViews = undefined;
    }
  }
  private unmountAll(views: Iterable<Component>): void {
    let failures: unknown[] | undefined;
    for (const child of views) {
      try {
        this.unmount(child);
      } catch (error) {
        (failures ??= []).push(error);
      }
    }
    if (failures) {
      for (const extra of failures.slice(1)) console.error("Additional component teardown failed", extra);
      throw failures[0];
    }
  }
}

function localIndex(previous: Component[]): Map<string, Component> {
  const local = new Map<string, Component>();
  for (const child of previous) {
    const slot = slotOf(child);
    if (!slot.model && slot.key !== undefined) local.set(slot.key, child);
  }
  return local;
}
