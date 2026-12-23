import { Signal, batch, computed, signal } from "@preact/signals-core";
import cloneDeep from "lodash/cloneDeep";

import { Anchor } from "../../components/canvas/anchors";
import { Block } from "../../components/canvas/blocks/Block";
import { BaseConnection, TBaseConnectionProps, TBaseConnectionState } from "../../components/canvas/connections";
import type { TLabel, TMultipointConnection } from "../../components/canvas/connections/types";
import { TGraphLayerContext } from "../../components/canvas/layers/graphLayer/GraphLayer";
import { TConnectionColors } from "../../graphConfig";
import { ESelectionStrategy, ISelectionBucket } from "../../services/selection/types";
import { generateRandomId } from "../../utils/functions/generateRandomId";
import { track } from "../../utils/functions/track";
import { TPoint } from "../../utils/types/shapes";
import type { BlockState, TBlockId } from "../block/Block";

import { ConnectionsStore } from "./ConnectionList";
import { PortState, TPortId } from "./port/Port";
import { createAnchorPortId, createBlockPointPortId } from "./port/utils";

export const IS_CONNECTION_TYPE = "Connection" as const;
export type { TLabel, TMultipointConnection };

export type TConnectionId = string | number;

export type TConnectionBlockPoint = {};

export type TConnectionPortPoint = {};

export type TConnection = {
  id?: TConnectionId;
  sourceBlockId?: TBlockId;
  targetBlockId?: TBlockId;
  sourceAnchorId?: string;
  targetAnchorId?: string;

  sourcePortId?: TPortId;
  targetPortId?: TPortId;

  label?: string;
  styles?: Partial<TConnectionColors> & {
    dashes?: number[];
  };
  dashed?: boolean;
} & (TConnectionBlockPoint | TConnectionPortPoint);

function hasId<T>(id: T | null | undefined): id is T {
  return id !== undefined && id !== null;
}

/**
 * A waiting connection can outlive its block. Observe the port's owner and the block binding
 * so removal and replacement are visible even when the point itself has not changed.
 */
function endpointBlockState(port: PortState): BlockState | undefined {
  // owner is a fast, non-reactive reference. A waiting port survives its endpoint.
  track(port.$state);
  const component = port.component;
  if (component instanceof Block) {
    const state = component.connectedState;
    track(state.$viewComponent);
    return state;
  }
  if (component instanceof Anchor) {
    const owner = component.getParent();
    const state = owner instanceof Block ? owner.connectedState : component.getBlockState();
    track(state.$viewComponent);
    return state;
  }
  return undefined;
}

export class ConnectionState<T extends TConnection = TConnection> {
  protected $rawState: Signal<T & { id: TConnectionId }>;

  private readonly missingSourcePortId = Symbol("missing source endpoint");
  private readonly missingTargetPortId = Symbol("missing target endpoint");

  /** Connection data. Read the current selection with isSelected(). */
  public $state = computed(() => ({
    ...this.$rawState.value,
  }));

  private $destroyed = signal(false);

  public get id() {
    return this.$state.value.id;
  }

  public get sourceBlockId() {
    return this.$state.value.sourceBlockId;
  }

  public get sourceAnchorId() {
    return this.$state.value.sourceAnchorId;
  }

  public get targetBlockId() {
    return this.$state.value.targetBlockId;
  }

  public get targetAnchorId() {
    return this.$state.value.targetAnchorId;
  }

  public $sourcePortId = computed(() => {
    const state = this.$state.value;
    if (hasId(state.sourcePortId)) return state.sourcePortId;
    if (!hasId(state.sourceBlockId)) return this.missingSourcePortId;
    if (hasId(state.sourceAnchorId)) return createAnchorPortId(state.sourceBlockId, state.sourceAnchorId);
    return createBlockPointPortId(state.sourceBlockId, false);
  });

  public $targetPortId = computed(() => {
    const state = this.$state.value;
    if (hasId(state.targetPortId)) return state.targetPortId;
    if (!hasId(state.targetBlockId)) return this.missingTargetPortId;
    if (hasId(state.targetAnchorId)) return createAnchorPortId(state.targetBlockId, state.targetAnchorId);
    return createBlockPointPortId(state.targetBlockId, true);
  });

  public readonly $sourcePortState = computed(() => {
    const portId = this.$sourcePortId.value;
    if (this.$destroyed.value) return new PortState({ id: portId, x: 0, y: 0, lookup: true });
    let port = this.store.getPort(portId);
    if (!port) {
      port = this.store.observePort(portId, this);
    } else if (!port.observers.has(this)) {
      port.addObserver(this);
    }
    return port;
  });

  public readonly $targetPortState = computed(() => {
    const portId = this.$targetPortId.value;
    if (this.$destroyed.value) return new PortState({ id: portId, x: 0, y: 0, lookup: true });
    let port = this.store.getPort(portId);
    if (!port) {
      port = this.store.observePort(portId, this);
    } else if (!port.observers.has(this)) {
      port.addObserver(this);
    }
    return port;
  });

  public readonly $sourcePort = computed(() => {
    return this.$sourcePortState.value.$state.value;
  });

  public readonly $targetPort = computed(() => {
    return this.$targetPortState.value.$state.value;
  });

  /* @deprecated use $sourcePortState instead */
  public readonly $sourceBlock = computed(() => endpointBlockState(this.$sourcePortState.value));

  /* @deprecated use $targetPortState instead */
  public readonly $targetBlock = computed(() => endpointBlockState(this.$targetPortState.value));

  /**
   * True when both source and target blocks are hidden (e.g. both inside a
   * collapsed group). When true the connection should not be rendered.
   */
  public readonly $hidden = computed(() => {
    // The target is read only while the source is hidden: a visible source keeps the line shown.
    if (!endpointBlockState(this.$sourcePortState.value)?.$hidden.value) return false;
    return endpointBlockState(this.$targetPortState.value)?.$hidden.value ?? false;
  });

  public $geometry = computed((): [TPoint, TPoint] | undefined => {
    const sourcePort = this.$sourcePortState.value;
    const targetPort = this.$targetPortState.value;
    if (!sourcePort.lookup && !targetPort.lookup && !sourcePort.effectiveLookup && !targetPort.effectiveLookup) {
      return [sourcePort.$point.value, targetPort.$point.value];
    }
    return undefined;
  });

  public static getConnectionId(connection: TConnection) {
    if (hasId(connection.id)) return connection.id;
    if (
      hasId(connection.sourcePortId) ||
      hasId(connection.targetPortId) ||
      (!hasId(connection.sourceBlockId) && !hasId(connection.targetBlockId))
    )
      return generateRandomId("connection");
    if (hasId(connection.sourceAnchorId) && hasId(connection.targetAnchorId)) {
      return [connection.sourceAnchorId, connection.targetAnchorId].join(":");
    }
    return [connection.sourceBlockId, connection.targetBlockId].join(":");
  }

  private viewComponent?: BaseConnection<TBaseConnectionProps, TBaseConnectionState, TGraphLayerContext, T>;

  constructor(
    public store: ConnectionsStore,
    connectionState: T,
    private readonly connectionSelectionBucket: ISelectionBucket<string | number>
  ) {
    const id = ConnectionState.getConnectionId(connectionState);
    this.$rawState = signal({ ...connectionState, id });
  }

  /**
   * Sets the view component for this connection state
   * @param viewComponent - The BaseConnection component instance
   * @returns {void}
   */
  public setViewComponent<P extends TBaseConnectionProps, S extends TBaseConnectionState, C extends TGraphLayerContext>(
    viewComponent: BaseConnection<P, S, C, T>
  ) {
    this.viewComponent = viewComponent;
  }

  /** @internal A late teardown must not clear a replacement with the same id. */
  public unsetViewComponent(view: object): void {
    if (this.viewComponent === view) this.viewComponent = undefined;
  }

  /**
   * Gets the view component associated with this connection state.
   * @returns The BaseConnection view component or undefined if not set.
   */
  public getViewComponent() {
    return this.viewComponent;
  }

  /**
   * Checks if the connection is currently selected.
   * @returns True if the connection is selected, false otherwise.
   */
  public isSelected(): boolean {
    return this.connectionSelectionBucket.isSelected(this.$rawState.peek().id);
  }

  /** Whether this state is still the entity registered under its ID. */
  public isAttached(): boolean {
    return !this.$destroyed.value && this.store.getConnectionState(this.id) === this;
  }

  public setSelection(selected: boolean, strategy: ESelectionStrategy = ESelectionStrategy.REPLACE) {
    if (!this.isAttached()) return;
    this.store.setConnectionsSelection([this.id], selected, strategy);
  }

  /**
   * @deprecated Use `toJSON` instead.
   * @returns {TConnection} A deep copy of the connection data
   */
  public asTConnection(): T & { id: TConnectionId } {
    return cloneDeep({
      ...this.$rawState.toJSON(),
    });
  }

  /**
   * Converts the connection state to a plain JSON object
   * @returns {TConnection} A deep copy of the connection data
   */
  public toJSON(): T & { id: TConnectionId } {
    return cloneDeep({
      ...this.$rawState.toJSON(),
    });
  }

  /**
   * Updates the connection with new data
   * @param connection - Partial connection data to update
   * @returns {void}
   */
  public updateConnection(connection: Partial<T>): void {
    if (this.$destroyed.value) return;
    const current = this.$rawState.value;
    this.writeConnection({
      ...current,
      ...connection,
      styles: { ...current.styles, ...connection.styles },
      id: current.id,
    });
  }

  /** @internal Set the full authored row while retaining the connection's identity and view. */
  public replaceConnection(connection: T): void {
    if (this.$destroyed.value) return;
    const previous = this.$rawState.value;
    const next = { ...connection, id: previous.id };
    this.writeConnection(next);
  }

  private writeConnection(next: T & { id: TConnectionId }): void {
    const sourceId = this.$sourcePortId.value;
    const targetId = this.$targetPortId.value;
    try {
      batch(() => {
        this.$rawState.value = next;
        if (this.viewComponent?.isMounted()) this.viewComponent.performRender();
      });
    } finally {
      // A synchronous subscriber can restore an ownerless endpoint or throw.
      // Keep any ID that still belongs to either end after that callback.
      const source = this.$sourcePortId.value,
        target = this.$targetPortId.value;
      batch(() => {
        if (sourceId !== source && sourceId !== target) this.store.unobservePort(sourceId, this);
        if (targetId !== sourceId && targetId !== source && targetId !== target)
          this.store.unobservePort(targetId, this);
      });
    }
  }

  /**
   * Clean up port observers when connection is destroyed
   * @returns {void}
   */
  public destroy(): void {
    if (this.$destroyed.value) return;
    batch(() => {
      this.$destroyed.value = true;
      this.store.unobservePort(this.$sourcePortId.value, this);
      this.store.unobservePort(this.$targetPortId.value, this);
    });
  }
}
