import type { TSceneElement } from "../../types";

import type { TSlotOf } from "./encodeRects";

type TBinding = {
  element: TSceneElement;
  row: number;
  primitives: TSceneElement["primitives"];
  resolve: TSlotOf;
};

/** Reverse index for local rows, including names with no rule yet (slot zero). */
export class PartSlotUsers {
  private readonly bindings = new Map<string, TBinding>();
  private readonly rows = new Map<number, Map<string, Set<TSceneElement>>>();

  public get(id: string): TSlotOf | undefined {
    return this.bindings.get(id)?.resolve;
  }

  public bind(element: TSceneElement, resolve: TSlotOf, shared: TSlotOf): void {
    const { id, styleId: row, primitives } = element;
    if (resolve === shared) {
      if (this.bindings.size) this.delete(id);
      return;
    }
    const old = this.bindings.get(id);
    if (old?.element === element && old.row === row && old.primitives === primitives) {
      old.resolve = resolve;
      return;
    }
    if (old) this.delete(id);
    this.bindings.set(id, { element, row, primitives, resolve });
    let parts = this.rows.get(row);
    if (!parts) this.rows.set(row, (parts = new Map()));
    for (const { part } of primitives) {
      if (part === undefined) continue;
      let users = parts.get(part);
      if (!users) parts.set(part, (users = new Set()));
      users.add(element);
    }
  }

  public changed(row: number, before: TSlotOf, after: TSlotOf): Iterable<TSceneElement> {
    const parts = this.rows.get(row);
    if (!parts) return [];
    const result = new Set<TSceneElement>();
    for (const [part, users] of parts) {
      if (before(part) === after(part)) continue;
      for (const element of users) result.add(element);
    }
    return result;
  }

  public delete(id: string): void {
    const old = this.bindings.get(id);
    if (!old) return;
    this.bindings.delete(id);
    const parts = this.rows.get(old.row);
    if (!parts) return;
    for (const { part } of old.primitives) {
      if (part === undefined) continue;
      const users = parts.get(part);
      if (!users) continue;
      // The store mutates the element in place, but replaces its primitives array.
      users.delete(old.element);
      if (!users.size) parts.delete(part);
    }
    if (!parts.size) this.rows.delete(old.row);
  }

  public clear(): void {
    this.bindings.clear();
    this.rows.clear();
  }
}
