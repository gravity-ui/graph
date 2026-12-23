import { HAS_NODE_ENV } from "../utils/development";

import type { Component } from "./Component";
import { DetachedUpdates } from "./DetachedUpdates";
import type { TDetachedEntry } from "./DetachedUpdates";
import { Scheduler } from "./Scheduler";
import { Tree } from "./Tree";
import { construct } from "./construction";
import type { ChildDescriptor } from "./descriptors";
import { reportDuplicateKeys } from "./descriptors";
import { accept, disposed, paint, placement, prepare } from "./scene/lifecycle";

type Context = { scheduler: Scheduler; globalIterateId: number; detachedUpdates: DetachedUpdates };

/** Adapter used only by walked layers, imperative components and their legacy retained descendants. */
export class TreeHost {
  public readonly treeNode: Tree;
  public readonly context: Context;
  public readonly children = new Map<string, Component>();
  public readonly scene = undefined;
  public childrenKeys: string[] = [];
  public prevChildrenArr?: ChildDescriptor[];
  public detached?: TDetachedEntry;
  public updating = false;
  public unmounted = false;
  public prepared = false;
  public iterateId = 0;
  private stringRef?: string;
  private updated = false;

  constructor(
    private readonly view: Component,
    public readonly parent: Component | undefined,
    detached: boolean
  ) {
    if (detached && !parent)
      throw new Error(`${view.constructor.name} is retained: mount it as a child of a component in a tree`);
    this.treeNode = new Tree(view);
    const host = parent?.[placement];
    if (host?.scene) throw new Error("Cannot walk a child of a scene component");
    this.context = host?.context ?? {
      scheduler: new Scheduler(),
      globalIterateId: 0,
      detachedUpdates: new DetachedUpdates(),
    };
    if (!host) this.treeNode.detachedUpdates = this.context.detachedUpdates;
    if (host && detached) {
      this.treeNode.host = host.detached ? host.treeNode.host : host.treeNode;
      this.detached = {
        slot: -1,
        appliedFrame: -1,
        apply: () => {
          if (this.unmounted) return;
          try {
            this.view.prepareUpdate();
          } finally {
            this.prepared = false;
          }
        },
      };
    }
  }

  public isIterated(): boolean {
    if (this.detached) {
      const parent = this.parent;
      if (this.unmounted || !parent?.isIterated()) return false;
      const host = parent[placement];
      return !host.scene && (Boolean(host.detached) || host.treeNode.childrenWalkAllowed);
    }
    return this.treeNode.scope ? this.treeNode.isTraversalAllowed() : this.iterateId === this.context.globalIterateId;
  }

  public isInViewport(): boolean {
    if (this.detached && (this.unmounted || !this.treeNode.host?.walksDetachedChildren())) return false;
    return this.treeNode.isVisible();
  }

  public request(): void {
    this.prepared = false;
    if (this.detached) {
      if (this.unmounted) return;
      this.context.detachedUpdates.enqueue(this.detached);
    }
    this.context.scheduler.scheduleUpdate();
    if (!this.detached) this.treeNode.requestWalk();
  }

  public unmount(): void {
    if (this.detached) this.context.detachedUpdates.delete(this.detached);
    for (const key of this.childrenKeys) {
      const child = this.children.get(key);
      if (child) this.removeChild(key, child);
    }
    this.treeNode.clearChildren();
    this.childrenKeys = [];
    this.prevChildrenArr = undefined;
    if (!this.parent) {
      this.context.scheduler.setRoot(undefined);
      this.context.detachedUpdates.clear();
    } else this.request();
  }

  public prepareUpdate(): boolean {
    if (this.prepared) return this.walkChildren;
    if (!this.parent) this.context.globalIterateId++;
    this.iterateId = this.context.globalIterateId;
    this.prepared = true;
    this.updating = true;
    try {
      return (this.walkChildren = this.view[prepare]());
    } catch (error) {
      this.prepared = false;
      throw error;
    } finally {
      this.updating = false;
    }
  }

  private walkChildren = true;
  private previousWalk = true;
  public iterate(): boolean {
    const node = this.treeNode;
    const prepared = node.framePrepared;
    const visible = node.frameVisible;
    node.framePrepared = false;
    node.frameVisible = true;
    if (!prepared) this.view.prepareUpdate();
    this.prepared = false;
    if (!node.scope) node.setChildrenWalkAllowed(this.walkChildren);
    this.walkChildren = this.view[paint](visible && (node.scope !== undefined || this.view.isInViewport()));
    if (this.walkChildren !== this.previousWalk) {
      this.previousWalk = this.walkChildren;
      if (node.scope && this.walkChildren !== node.childrenWalkAllowed) this.view.performRender();
    }
    return this.walkChildren;
  }

  private mountChild(descriptor: ChildDescriptor, key: string): void {
    if (this.detached && (descriptor.klass as { mode?: string }).mode !== "retained") {
      throw new Error(
        `${descriptor.klass.name} cannot be a child of retained ${this.view.constructor.name}: children of a retained component must be retained`
      );
    }
    const child = construct(descriptor, this.view);
    this.children.set(key, child);
    const ref = descriptor.options.ref;
    if (typeof ref === "function") Reflect.apply(ref, undefined, [child]);
    else if (typeof ref === "string") {
      const slot = child[placement];

      slot.stringRef = ref;
      this.view.$[ref] = child;
    }
    const slot = child[placement];
    if (slot.detached) child.performRender();
  }

  private removeChild(key: string, child: Component): void {
    const slot = child[placement];
    const ref = slot.stringRef;
    if (typeof ref === "string" && this.view.$[ref] === child) delete this.view.$[ref];
    child[disposed]();
    this.children.delete(key);
    if (slot.treeNode) this.treeNode.remove(slot.treeNode);
  }

  public reconcile(next: void | ChildDescriptor[]): void {
    if (!next || next === this.prevChildrenArr) return;
    const previousKeys = this.childrenKeys ?? [];
    const nextKeys: string[] = [];
    const descriptorsToMount: Array<{ key: string; descriptor: ChildDescriptor }> = [];

    next.forEach((descriptor, index) => {
      const key = String(descriptor.options.key ?? `${descriptor.klass.name}|${index}|defaultKey`);
      const child = this.children?.get(key);
      nextKeys.push(key);
      if (child && child.constructor === descriptor.klass) {
        // Each descriptor came from its concrete factory; this is the shared runtime update boundary.
        child[accept](descriptor.props, false);
        const slot = child[placement];

        slot.updated = true;
        // A reconciliation is new data for this frame: a detached child that already applied in it applies again.
        // Each reconciliation allows one more application, and a parent reconciles at most once per own preparation.
        if (slot.detached) slot.detached.appliedFrame = -1;
      } else {
        descriptorsToMount.push({ key, descriptor });
      }
    });
    if (HAS_NODE_ENV && process.env.NODE_ENV !== "production") reportDuplicateKeys(this.view, nextKeys);

    previousKeys.forEach((key) => {
      const child = this.children?.get(key);
      if (!child) return;
      const slot = child[placement];
      if (slot.updated) {
        slot.updated = false;
      } else this.removeChild(key, child);
    });
    try {
      descriptorsToMount.forEach(({ key, descriptor }) => this.mountChild(descriptor, key));
    } catch (error) {
      // A constructor or ref that throws: the children mounted before it are recorded, so the next reconcile updates
      // or removes them, and that reconcile runs even for the same descriptor list, which was not applied.
      this.prevChildrenArr = [];
      this.recordChildren(nextKeys.filter((key) => this.children?.has(key)));
      throw error;
    }
    this.prevChildrenArr = next;
    const detachedCount = this.recordChildren(nextKeys);
    // Without culling the walk paints this component right after this reconciliation: its detached children apply
    // first. A culled tree applies them after its preparation, and a running flush reaches them itself.
    if (detachedCount > 0 && !this.treeNode.scope) this.context.detachedUpdates.flush();
  }

  /** Records the children of these keys in order and walks the attached ones; returns how many are detached. */
  private recordChildren(keys: string[]): number {
    this.childrenKeys = keys;
    const children: Tree[] = [];
    let detachedOrder = 0;
    keys.forEach((key) => {
      const child = this.children?.get(key);
      if (!child) return;
      // Detached children are not walked; they keep their reconcile order for hit testing.
      const slot = child[placement];

      if (slot.detached) slot.treeNode.renderOrder = detachedOrder++;
      else children.push(slot.treeNode);
    });
    this.treeNode.setChildren(children);
    return detachedOrder;
  }

  public applyNow(passes: number): void {
    const updates = this.context.detachedUpdates;
    const apply = (host: TreeHost): boolean => {
      if (host.unmounted) return false;
      let applied = false;
      const entry = host.detached;
      if (entry && entry.slot >= 0 && !host.updating) {
        updates.delete(entry);
        entry.apply();
        applied = true;
      }
      for (const child of host.children.values()) {
        const slot = child[placement];

        if (apply(slot)) applied = true;
      }
      return applied;
    };
    updates.isolate(() => {
      if (!this.detached && !this.updating && !this.prepared) {
        this.view.prepareUpdate();
        this.prepared = false;
      }
      for (let pass = 0; pass < passes; pass++) if (!apply(this)) return;
    });
  }
}
