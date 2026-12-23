import { Signal, batch, computed, effect, signal, untracked } from "@preact/signals-core";
import isPlainObject from "lodash/isPlainObject";

import { Component } from "../../../lib/scene/Component";
import { TPoint } from "../../../utils/types/shapes";

function isPlainRecord(value: unknown): value is Record<PropertyKey, unknown> {
  return isPlainObject(value);
}

export const IS_PORT_TYPE = "Port" as const;

export type TPortId = string | number | symbol;

/**
 * Port data structure
 * Represents a connection point that can be attached to blocks, anchors, or custom components
 */
export type TPort<T = unknown> = {
  /** Unique identifier for the port */
  id: TPortId;
  /** X coordinate of the port */
  x: number;
  /** Y coordinate of the port */
  y: number;
  /** Component that owns this port (block, anchor, etc.) */
  component?: Component;
  /** Whether the port is waiting for position data from its component */
  lookup?: boolean;
  /** Arbitrary metadata (port doesn't know what's inside) */
  meta?: T;
};

/** @internal Only the anchor displaying this port needs a direct invalidation. */
export const portChanged = Symbol("portChanged");

export type PortChange = "state" | "point" | "meta" | "ownership";

interface PortListener {
  [portChanged](signal: Signal<TPort>, change: PortChange): void;
}

function listensToPort(owner?: Component): owner is Component & PortListener {
  return Boolean(owner && portChanged in owner);
}

/**
 * Keep the public writable signal, including writes that bypass updatePort(). Only a mounted
 * anchor needs a recipient. A retained signal must not keep the former owner or port alive.
 */
class PortSignal<T> extends Signal<TPort<T>> {
  public declare listener?: PortListener;

  public override get value(): TPort<T> {
    return super.value;
  }

  public override set value(next: TPort<T>) {
    const listener = this.listener;
    if (!listener) {
      super.value = next;
      return;
    }
    const previous = this.peek();
    if (previous === next) return;
    batch(() => {
      super.value = next;
      untracked(() => listener[portChanged](this, Object.is(previous.meta, next.meta) ? "state" : "meta"));
    });
  }
}

/**
 * PortState - Reactive state container for a connection port
 *
 * Manages the lifecycle and state of a port, including position updates,
 * component ownership, and listener management for connections that use this port.
 *
 * ## Key Concepts:
 *
 * ### Lazy Creation
 * Ports are created on-demand when connections need them, even if the target
 * component doesn't exist yet. This solves initialization order problems.
 *
 * ### Lookup State
 * When `lookup: true`, the port is waiting for its component to provide coordinates.
 * When `lookup: false`, the port has valid coordinates and can be used for rendering.
 *
 * ### Listener Management
 * Tracks which components are listening to this port's changes. When no listeners
 * remain and no component owns the port, it can be safely garbage collected.
 */
export class PortState<T = unknown> {
  public $state: Signal<TPort<T>>;

  public owner?: Component;

  private $delegate = signal<PortState | undefined>(undefined);

  private savedPoint: TPoint | undefined;
  private declare stopPoint?: () => void;

  /**
   * Set of references observing this port's changes
   *
   * Used for reference counting to determine when the port can be safely deleted.
   * Stores actual object references to ensure accurate counting and prevent duplicates.
   */
  public observers = new Set<unknown>();

  /**
   * Get the port's unique identifier
   *
   * @returns {TPortId} The port's ID
   */
  public get id(): TPortId {
    return this.$state.value.id;
  }

  /**
   * Get the port's effective X coordinate (respects delegation)
   *
   * @returns {number} The X coordinate
   */
  public get x(): number {
    return this.$point.value.x;
  }

  /**
   * Get the port's effective Y coordinate (respects delegation)
   *
   * @returns {number} The Y coordinate
   */
  public get y(): number {
    return this.$point.value.y;
  }

  /**
   * Get the component that owns this port
   *
   * @returns {Component | undefined} The owning component, if any
   */
  public get component(): Component | undefined {
    return this.owner || this.$state.value.component;
  }

  public $point = computed((): TPoint => {
    const delegate = this.$delegate.value;
    if (delegate) {
      return delegate.$point.value;
    }
    return { x: this.$state.value.x, y: this.$state.value.y };
  });

  /**
   * Get whether the port is in lookup state (waiting for coordinates)
   *
   * @returns {boolean | undefined} True if waiting for coordinates, false if resolved
   */
  public get lookup(): boolean | undefined {
    return this.$state.value.lookup;
  }

  /** Whether the port supplying the effective point is still waiting for coordinates. */
  public get effectiveLookup(): boolean | undefined {
    const delegate = this.$delegate.value;
    return delegate ? delegate.effectiveLookup : this.lookup;
  }

  /**
   * Get the port's metadata
   *
   * @returns {T | undefined} The metadata attached to this port
   */
  public get meta(): T | undefined {
    return this.$state.value.meta;
  }

  constructor(port: TPort<T>) {
    this.$state = new PortSignal<T>({ ...port });
    // Initialize owner if component was provided in the constructor
    if (port.component) {
      this.owner = port.component;
      this.watchOwner();
    }
  }

  private watchOwner(reattach = false): void {
    if (this.stopPoint) {
      this.stopPoint();
      this.stopPoint = undefined;
    }
    const state = this.$state;
    const owner = listensToPort(this.owner) ? this.owner : undefined;
    if (state instanceof PortSignal && state.listener !== owner) state.listener = owner;
    if (!owner) return;
    // A live anchor regaining this port may have missed metadata writes while detached.
    if (reattach && owner.isMounted()) owner[portChanged](state, "ownership");
    if (state instanceof PortSignal) {
      if (this.$delegate.peek()) {
        // Follow the computed chain, so a retarget with equal coordinates switches dependencies too.
        this.stopPoint = this.$point.subscribe(() => owner[portChanged](state, "point"));
      }
    } else {
      // A caller-supplied Signal installed before attachment has no direct delivery in its setter.
      let meta = state.peek().meta;
      this.stopPoint = effect(() => {
        this.getPoint();
        const current = state.value.meta;
        const changed = !Object.is(current, meta);
        meta = current;
        untracked(() => owner[portChanged](state, changed ? "meta" : "point"));
      });
    }
  }

  private changeOwner(owner: Component | undefined): void {
    const previous = this.owner;
    if (previous === owner) return;
    this.owner = owner;
    this.watchOwner(true);
    if (listensToPort(previous) && previous.isMounted()) previous[portChanged](this.$state, "ownership");
  }

  /**
   * Set the component that owns this port
   * @param owner Component that will own this port (block, anchor, etc.)
   * @returns void
   */
  public setOwner(owner: Component): void {
    batch(() => {
      this.changeOwner(owner);
      this.updatePort({ component: owner, lookup: false });
    });
  }

  /**
   * Remove the current owner from this port
   */
  public removeOwner(): void {
    batch(() => {
      this.changeOwner(undefined);
      this.updatePort({ component: undefined, lookup: true });
    });
  }

  /**
   * Add an observer reference to this port
   * Stores the actual reference for accurate counting
   * @param observer The object observing this port
   */
  public addObserver(observer: unknown): void {
    this.observers.add(observer);
  }

  /**
   * Remove an observer reference from this port
   * Removes the actual reference from the set
   * @param observer The object to stop observing this port
   */
  public removeObserver(observer: unknown): void {
    this.observers.delete(observer);
  }

  /**
   * Update the port's position coordinates.
   * When delegated, the position is saved but does not affect getPoint() —
   * the effective position comes from the delegate port.
   * @param x New X coordinate
   * @param y New Y coordinate
   */
  public setPoint(x: number, y: number): void {
    if (this.$delegate.value) {
      this.savedPoint = { x, y };
      return;
    }
    // The same point writes nothing: a new state would make every connection at this port recompute its geometry
    // (a block calls this for each of its ports on every state change, a meta-only update included).
    const state = this.$state.peek();
    if (Object.is(state.x, x) && Object.is(state.y, y)) return;
    this.updatePort({ x, y });
  }

  public getPoint(): TPoint {
    return this.$point.value;
  }

  /**
   * Delegate this port to mirror another port's position.
   * While delegated, getPoint() returns the target port's position.
   * Any setPoint() calls are saved and restored on undelegate().
   * @param target The port to mirror
   */
  public delegate(target: PortState): void {
    const first = !this.$delegate.peek();
    if (first) this.savedPoint = { x: this.$state.value.x, y: this.$state.value.y };
    batch(() => {
      this.$delegate.value = target;
      if (first) this.watchOwner();
    });
  }

  /**
   * Remove delegation and restore the last saved position.
   * If setPoint() was called during delegation, the last value is used.
   * Otherwise, the position from before delegation is restored.
   */
  public undelegate(): void {
    batch(() => {
      const saved = this.savedPoint;
      this.savedPoint = undefined;
      this.$delegate.value = undefined;
      this.watchOwner();
      if (saved) this.updatePort(saved);
    });
  }

  /**
   * Whether this port is currently delegated to another port
   */
  public get isDelegated(): boolean {
    return this.$delegate.value !== undefined;
  }

  /**
   * Update port state with partial data
   * @param port Partial port data to merge with current state
   */
  public updatePort(port: Partial<TPort<T>>): void {
    const previous = this.$state.value.meta;
    const incoming = port.meta;
    const meta = isPlainRecord(previous) && isPlainRecord(incoming) ? { ...previous, ...incoming } : incoming;
    this.$state.value = {
      ...this.$state.value,
      ...port,
      ...("meta" in port ? { meta } : {}),
      id: this.id,
    };
  }

  /** @internal Remove hooks installed by an anchor that is going away, preserving later client writes. */
  public restoreMountMeta(previous: unknown, mounted: unknown): void {
    const current = this.$state.peek();
    if (current.meta === mounted) {
      this.$state.value = { ...current, meta: previous as T };
    } else if (isPlainRecord(mounted) && isPlainRecord(current.meta)) {
      const next = { ...current.meta };
      for (const key of Reflect.ownKeys(mounted)) {
        if (!Object.is(Reflect.get(current.meta, key), mounted[key])) continue;
        if (isPlainRecord(previous) && Object.prototype.hasOwnProperty.call(previous, key)) {
          Reflect.set(next, key, previous[key]);
        } else Reflect.deleteProperty(next, key);
      }
      this.$state.value = { ...current, meta: next };
    }
  }

  /**
   * Check if this port can be safely deleted
   * @returns true if port has no owner and no observers
   */
  public canBeDeleted(): boolean {
    return !this.owner && this.observers.size === 0;
  }
}
