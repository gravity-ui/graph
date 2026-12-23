import { computed, signal } from "@preact/signals-core";

import { Graph } from "../../../graph";
import { ESchedulerPriority } from "../../../lib";
import { Component } from "../../../lib/scene/Component";
import { GraphComponent } from "../../../lib/scene/GraphComponent";
import { vectorDistance } from "../../../utils/functions";
import { TPoint } from "../../../utils/types/shapes";
import { debounce } from "../../../utils/utils/schedule";
import { RootStore } from "../../index";

import { PortState, TPortId } from "./Port";

export class PortsStore {
  public $ports = computed(() => {
    return Array.from(this.$portsMap.value.values());
  });

  public $portsMap = signal<Map<PortState["id"], PortState>>(new Map());

  constructor(
    public rootStore: RootStore,
    protected graph: Graph
  ) {}

  public createPort(id: TPortId, component?: Component): PortState {
    if (this.$portsMap.value.has(id)) {
      const existingPort = this.$portsMap.value.get(id);
      if (existingPort) {
        if (component) existingPort.setOwner(component);
        return existingPort;
      }
    }

    const newPort = new PortState({
      id,
      x: 0,
      y: 0,
      component,
      lookup: !component,
    });

    this.$portsMap.value.set(id, newPort);
    this.notifyPortMapChanged();
    return newPort;
  }

  public getPort(id: TPortId): PortState | undefined {
    return this.$portsMap.value.get(id);
  }

  public getOrCreatePort(id: TPortId, component?: Component): PortState {
    const existingPort = this.getPort(id);
    if (existingPort) {
      if (component && !existingPort.owner) {
        existingPort.setOwner(component);
      }
      return existingPort;
    }

    return this.createPort(id, component);
  }

  public deletePort(id: TPortId): boolean {
    const port = this.getPort(id);
    port?.removeOwner();
    port?.observers.clear();
    const deleted = this.$portsMap.value.delete(id);
    if (deleted) {
      this.notifyPortMapChanged();
    }
    return deleted;
  }

  public deletePorts(ids: TPortId[]): void {
    ids.forEach((id) => {
      const port = this.getPort(id);
      port?.removeOwner();
      port?.observers.clear();
      this.$portsMap.value.delete(id);
    });
    this.notifyPortMapChanged();
  }

  public clearPorts(): void {
    for (const port of this.$portsMap.value.values()) {
      port.removeOwner();
      port.observers.clear();
    }
    this.$portsMap.value.clear();
    this.notifyPortMapChanged();
  }

  protected notifyPortMapChanged = debounce(
    () => {
      this.$portsMap.value = new Map(this.$portsMap.value);
    },
    {
      priority: ESchedulerPriority.LOW,
      frameInterval: 1,
    }
  );

  public getPortsByComponent(component: Component): PortState[] {
    return this.$ports.value.filter((port) => port.component === component);
  }

  public ownPort(port: PortState, component: Component): void {
    port.addObserver(component);
  }

  public unownPort(port: PortState, component: Component): void {
    port.removeObserver(component);
    if (this.getPort(port.id) === port && port.observers.size === 0 && !port.component) {
      this.deletePort(port.id);
    }
  }

  public reset(): void {
    this.clearPorts();
    // A reset is final: publish the empty map now instead of on a later frame.
    this.notifyPortMapChanged.flush();
  }

  /**
   * Find the nearest port at given world coordinates
   * First finds components under cursor, then checks their ports
   *
   * @param point World coordinates to search from
   * @param searchRadius Maximum search radius in pixels (default: 0 - exact match)
   * @param filter Optional filter function to validate ports
   * @returns Nearest port within radius, or undefined if none found
   *
   * @example
   * ```typescript
   * const port = portsStore.findPortAtPoint(
   *   { x: 100, y: 200 },
   *   30,
   *   (port) => !port.lookup && port.owner !== undefined
   * );
   * ```
   */
  public findPortAtPoint(
    point: TPoint,
    searchRadius = 0,
    filter?: (port: PortState) => boolean
  ): PortState | undefined {
    // A spatial query: components transparent to pointer events keep their ports (`getElementOverPoint` skips them).
    const component = this.graph.getElementsOverPoint(point, [Component])[0];
    if (!component) {
      return undefined;
    }
    return this.findPortAtPointByComponent(component, point, searchRadius, filter);
  }

  /**
   * Find the nearest port at given world coordinates for a specific component
   *
   * @param component Component to search in
   * @param point World coordinates to search from
   * @param searchRadius Maximum search radius in pixels (default: 0 - exact match)
   * @param filter Optional filter function to validate ports
   * @returns Nearest port within radius, or undefined if none found
   */
  public findPortAtPointByComponent(
    component: Component,
    point: TPoint,
    searchRadius = 0,
    filter?: (port: PortState) => boolean
  ): PortState | undefined {
    if (!(component instanceof GraphComponent)) return undefined;
    const ports = component.getPorts();

    for (const port of ports) {
      // Skip ports in lookup state (no valid coordinates)
      if (port.lookup) continue;

      // Calculate vector distance
      const distance = vectorDistance(point, port);

      // Check if within radius and closer than previous
      if (distance <= searchRadius) {
        // Apply optional filter
        if (filter && !filter(port)) continue;
        return port;
      }
    }

    return undefined;
  }
}
