import { computed, signal } from "@preact/signals-core";

import { BaseConnection } from "../../components/canvas/connections";
import { Graph } from "../../graph";
import type { Component } from "../../lib/scene/Component";
import { MultipleSelectionBucket } from "../../services/selection/MultipleSelectionBucket";
import { ESelectionStrategy } from "../../services/selection/types";
import type { TSelectionDiff } from "../../services/selection/types";
import { RootStore } from "../index";

import { ConnectionState, TConnection, TConnectionId } from "./ConnectionState";
import { PortState, TPortId } from "./port/Port";
import { PortsStore } from "./port/PortList";

declare module "../../graphEvents" {
  interface GraphEventsDefinitions {
    "connection-selection-change": TSelectionDiff<TConnectionId>;
  }
}

export class ConnectionsStore {
  public $connections = computed(() => {
    return Array.from(this.$connectionsMap.value.values());
  });

  public $connectionsMap = signal<Map<TConnectionId, ConnectionState>>(new Map());

  /** @internal A publication that needs to reconcile connection views. */
  public readonly $viewRevision = signal(0);

  /**
   * Bucket for managing connection selection state
   * Resolves IDs to ConnectionState instances
   */
  public readonly connectionSelectionBucket: MultipleSelectionBucket<string | number, ConnectionState>;

  /**
   * @deprecated Use connectionSelectionBucket.$selectedEntities instead
   * Computed signal that returns selected connections as ConnectionState instances
   */
  public $selectedConnections = computed(() => {
    return this.connectionSelectionBucket.$selectedEntities.value;
  });

  /**
   * Computed signal that returns selected connections as BaseConnection instances
   * Automatically resolves ConnectionState to BaseConnection components via getViewComponent()
   * Use this when you need to work with rendered Connection components
   */
  public $selectedConnectionComponents = computed(() => {
    // Use the built-in $selectedComponents from BaseSelectionBucket
    return this.connectionSelectionBucket.$selectedComponents.value as BaseConnection[];
  });

  /**
   * Ports store instance
   * Note: Made public to allow subscription to port changes
   */
  public ports: PortsStore;

  constructor(
    public rootStore: RootStore,
    protected graph: Graph
  ) {
    this.ports = new PortsStore(this.rootStore, this.graph);
    // Create and register a selection bucket for connections
    this.connectionSelectionBucket = new MultipleSelectionBucket<string | number, ConnectionState>(
      "connection",
      (payload, defaultAction) => {
        return this.graph.executеDefaultEventAction("connection-selection-change", payload, defaultAction);
      },
      (element) => element instanceof BaseConnection,
      (ids) =>
        ids.map((id) => this.getConnectionState(id)).filter((conn): conn is ConnectionState => conn !== undefined)
    );

    this.connectionSelectionBucket.attachToManager(this.rootStore.selectionService);
  }

  /**
   * Claim ownership of a port (for Blocks, Anchors)
   * @param id Port identifier
   * @param owner Component that will own this port
   * @returns The port state
   */
  public claimPort(id: TPortId, owner: Component): PortState {
    const port = this.ports.getOrCreatePort(id);
    port.setOwner(owner);
    return port;
  }

  /**
   * Release ownership of a port (when Block/Anchor is destroyed)
   * @param id Port identifier
   * @param owner Component that currently owns this port
   */
  public releasePort(id: TPortId, owner: Component): void {
    const port = this.ports.getPort(id);
    if (port?.owner === owner) {
      try {
        port.removeOwner();
      } finally {
        this.checkAndDeletePort(id);
      }
    }
  }

  /**
   * Start observing a port (for Connections)
   * @param id Port identifier
   * @param observer The object that will observe this port
   * @returns The port state
   */
  public observePort(id: TPortId, observer: unknown): PortState {
    const port = this.ports.getOrCreatePort(id);
    port.addObserver(observer);
    return port;
  }

  /**
   * Stop observing a port (when Connection is destroyed)
   * @param id Port identifier
   * @param observer The object that was observing this port
   */
  public unobservePort(id: TPortId, observer: unknown): void {
    const port = this.ports.getPort(id);
    if (port) {
      port.removeObserver(observer);
      this.checkAndDeletePort(id);
    }
  }

  /**
   * Get a port by its ID
   * @param id Port identifier
   * @returns The port state if it exists
   */
  public getPort(id: TPortId): PortState | undefined {
    return this.ports.getPort(id);
  }

  /**
   * Get all ports
   * @returns Array of all port states
   */
  public getAllPorts(): PortState[] {
    return this.ports.$ports.value;
  }

  /**
   * Check if a port exists
   * @param id Port identifier
   * @returns true if port exists
   */
  public hasPort(id: TPortId): boolean {
    return this.ports.getPort(id) !== undefined;
  }

  /**
   * Check if a port can be deleted and delete it if possible
   * @param id Port identifier
   */
  private checkAndDeletePort(id: TPortId): void {
    const port = this.ports.getPort(id);
    if (port && port.canBeDeleted()) {
      this.ports.deletePort(id);
    }
  }

  public deletePorts(ports: TPortId[]) {
    this.ports.deletePorts(ports);
  }

  public updateConnections(connections: TConnection[]): void {
    if (!connections.length) return;
    // Mutate sequentially so getOrCreateConnection sees earlier entries of this batch (duplicate ids),
    // then publish a new Map reference: reassigning the same Map would not notify subscribers.
    let reconcileViews = false;
    connections.forEach((connection) => {
      const c = this.getOrCreateConnection(connection);
      const map = this.$connectionsMap.value;
      const id = c.id;
      if (map.get(id) !== c) {
        map.set(id, c);
        reconcileViews = true;
      }
      // A failed constructor can leave its unmounted view on the state.
      reconcileViews ||= !c.getViewComponent()?.isMounted();
    });
    this.notifyConnectionMapChanged(reconcileViews);
  }

  public setConnections(connections: TConnection[]) {
    const previous = this.$connectionsMap.value;
    this.$connectionsMap.value = new Map(
      connections.map((connection) => {
        const c = this.getOrCreateConnection(connection, "replace");
        return [c.id, c];
      })
    );
    for (const [id, state] of previous) {
      if (!this.$connectionsMap.value.has(id)) state.destroy();
    }
    this.$viewRevision.value = this.$viewRevision.peek() + 1;
  }

  protected getOrCreateConnection(connection: TConnection, mode: "update" | "replace" = "update") {
    const id = ConnectionState.getConnectionId(connection);
    const c = this.$connectionsMap.value.get(id);
    if (c) {
      if (mode === "replace") c.replaceConnection(connection);
      else c.updateConnection(connection);
      return c;
    }
    return new ConnectionState(this, connection, this.connectionSelectionBucket);
  }

  public addConnection(connection: TConnection): TConnectionId {
    const newConnection = this.getOrCreateConnection(connection);
    this.$connectionsMap.value.set(newConnection.id, newConnection);
    this.notifyConnectionMapChanged();
    return newConnection.id;
  }

  protected notifyConnectionMapChanged(reconcileViews = true) {
    this.$connectionsMap.value = new Map(this.$connectionsMap.value);
    if (reconcileViews) this.$viewRevision.value = this.$viewRevision.peek() + 1;
  }

  public deleteConnections(connections: ConnectionState[]) {
    connections.forEach((c) => {
      // Check this store: foreign handles are rejected; destroyed local handles can still be removed.
      if (this.getConnectionState(c.id) !== c) return;
      c.destroy(); // Clean up port observers
      this.$connectionsMap.value.delete(c.id);
    });
    this.notifyConnectionMapChanged();
  }

  public deleteSelectedConnections() {
    const selected = this.connectionSelectionBucket.$selectedEntities.value;
    if (selected.length) this.deleteConnections(selected);
  }

  /**
   * Updates connection selection using the SelectionService
   * @param ids Connection IDs to update selection for
   * @param selected Whether to select or deselect
   * @param strategy The selection strategy to apply
   */
  public setConnectionsSelection(
    ids: TConnectionId[],
    selected: boolean,
    strategy: ESelectionStrategy = ESelectionStrategy.REPLACE
  ) {
    if (selected) {
      this.connectionSelectionBucket.select(ids, strategy);
    } else {
      this.connectionSelectionBucket.deselect(ids);
    }
  }

  /**
   * Resets the selection for connections
   *
   * @returns {void}
   */
  public resetSelection() {
    this.connectionSelectionBucket.reset();
  }

  public getConnections(ids?: TConnectionId[]) {
    if (!ids || !ids.length) {
      return this.$connections.value;
    }
    const map = this.$connectionsMap.value;
    return ids.map((id) => map.get(id)).filter((connection): connection is ConnectionState => connection !== undefined);
  }

  public getConnectionState(id: TConnectionId): ConnectionState | undefined {
    return this.$connectionsMap.value.get(id);
  }

  public getConnection(id: TConnectionId): TConnection | undefined {
    return this.getConnectionState(id)?.toJSON();
  }

  public getConnectionStates(ids: TConnectionId[]) {
    return ids
      .map((id) => this.getConnectionState(id))
      .filter((connection): connection is ConnectionState => connection !== undefined);
  }

  public toJSON() {
    return this.$connections.value.map((c) => c.toJSON());
  }

  public reset() {
    // Clean up all connections first
    this.$connections.value.forEach((c) => {
      c.destroy();
    });

    this.setConnections([]);
    this.ports.reset();
  }
}
