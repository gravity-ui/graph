import { Graph } from "../../../graph";
import type { TScenePrimitive } from "../../../lib/scene/types";
import { defineTag } from "../../tags/defineTag";

class Tile {
  public static readonly entityType = "tile";
}

class OtherTile extends Tile {}

const viewport = { x: 0, y: 0, width: 100, height: 100 };
const rect = { kind: "rect", x: 0, y: 0, width: 10, height: 10 } as const;
const primitives: readonly TScenePrimitive[] = [{ ...rect, part: "body" }];
const shape = { x: 0, y: 0, zIndex: 1, primitives };

describe("graph.scene.entities", (): void => {
  let graph: Graph;
  beforeEach((): void => {
    graph = new Graph({});
  });
  afterEach((): void => graph.unmount());

  it("uses the class for rules and its string address for tags and queries", (): void => {
    const active = defineTag("active");
    const focus = defineTag("focus");
    const { scene } = graph;
    const scope = { levels: ["minimalistic"] } as const;
    scene.styles.add([
      { target: Tile, style: { parts: { body: { color: "red" } } } },
      { target: OtherTile, tags: [active], style: { parts: { body: { color: "green" } } } },
      { target: OtherTile, root: [focus], scope, style: { dim: 0.5 } },
    ]);
    scene.entities.add({ ...shape, id: "plain", entityType: Tile });
    scene.entities.add({ ...shape, id: "other", entityType: OtherTile });
    const drawnStyle = (id: string) => scene.store.getStyles()[scene.store.ownStyleOf(id)];
    expect(drawnStyle("other").base?.body?.color).toBe("red");
    scene.tags.set(active, { tile: ["plain", "other"] });
    expect(drawnStyle("other").parts?.body?.color).toBe("green");
    expect(drawnStyle("plain").parts?.body?.color).toBeUndefined();
    scene.tags.setRoot(focus, true);
    graph.cameraService.set({ scale: 0.05 });
    expect(scene.explain("tile", "other").style?.dim).toBe(0.5);
    const views = scene.query(viewport, { entityTypes: ["tile"] });
    expect(views.map(({ id }) => id)).toEqual(["plain", "other"]);
    scene.entities.update({ id: "other", x: 200 });
    expect(views[1].x).toBe(0);
    expect(scene.query(viewport).map(({ id }) => id)).toEqual(["plain"]);
  });

  it("releases nested bindings on parent deletion and can reuse the same ids", (): void => {
    const { scene } = graph;
    scene.entities.add({ ...shape, id: "parent", entityType: Tile });
    const child = { ...shape, id: "child", parent: "parent", childOrder: 3 };
    scene.entities.add({ ...child, entityType: OtherTile });
    expect(scene.query(viewport)[1]).toMatchObject({ parent: "parent", childOrder: 3 });
    expect(scene.explain("tile", "child").target).toBe("OtherTile");
    const childTags = scene.tags.$of("tile", "child");
    scene.entities.delete({ id: "parent" });
    expect(scene.explain("tile", "child").target).toBeUndefined();
    expect(scene.tags.$of("tile", "child")).not.toBe(childTags);
    scene.entities.add({ ...shape, id: "child", entityType: Tile });
    expect(scene.explain("tile", "child").target).toBe("Tile");
    scene.dispose();
    expect(scene.explain("tile", "child").target).toBeUndefined();
    expect(scene.query(viewport)).toEqual([]);
    const disposed = expect.objectContaining({ name: "InvalidStateError" });
    expect(() => scene.entities.add({ ...shape, id: "child" })).toThrow(disposed);
  });

  it("updates only the documented fields and derives bounds when primitives change", (): void => {
    const { scene } = graph;
    const add = { ...shape, id: "tile", entityType: Tile, hidden: true };
    scene.entities.add(add);
    const [before] = scene.query(viewport);
    const internal = { parent: "foreign", hidden: true, styleId: 999, order: 999 };
    const move = { id: "tile", x: 2, y: undefined, ...internal };
    scene.entities.update(move);
    expect(scene.query(viewport)[0]).toMatchObject({ ...before, x: 2 });
    scene.entities.update({ id: "tile", primitives: [{ ...rect, x: 50, width: 5, height: 8 }] });
    expect(scene.query(viewport)[0].bounds).toEqual({ minX: 50, minY: 0, maxX: 55, maxY: 8 });
  });

  it("leaves another writer's replacement with the same id to its owner", (): void => {
    const { scene } = graph;
    scene.entities.add({ ...shape, id: "tile", entityType: Tile });
    scene.entities.delete({ id: "tile" });
    const otherOwner = {};
    const replacement = scene.store.add(
      { ...shape, id: "tile", bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 } },
      otherOwner
    );
    const ownershipError = expect.objectContaining({ name: "NoModificationAllowedError" });
    expect(() => scene.entities.update({ id: "tile", x: 5 })).toThrow(ownershipError);
    expect(() => scene.entities.delete({ id: "tile" })).toThrow("not owned");
    scene.dispose();
    expect(scene.store.get("tile")).toBe(replacement);
    expect(scene.store.writerOf("tile")).toBe(otherOwner);
    expect(replacement.x).toBe(0);
  });

  it("rejects deletion of a subtree with a component-owned descendant", (): void => {
    const { scene } = graph;
    scene.entities.add({ ...shape, id: "parent", entityType: Tile });
    scene.entities.add({ ...shape, id: "data-child", parent: "parent", entityType: Tile });
    const bounds = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    const record = scene.store.add({ ...shape, id: "component", parent: "data-child", bounds }, {});
    expect(() => scene.entities.delete({ id: "parent" })).toThrow("component is not owned");
    expect(scene.store.get("component")).toBe(record);
    const ids = scene.query(viewport).map(({ id }) => id);
    expect(ids).toEqual(["parent", "data-child", "component"]);
  });

  it("allows listener updates and rolls back an add when notification fails", (): void => {
    const { scene } = graph;
    const item = { ...shape, id: "retry", entityType: Tile };
    const stop = scene.store.subscribe(({ type }) => {
      if (type !== "add") return;
      scene.entities.update({ id: item.id, x: 8 });
      throw new Error("add listener failed");
    });
    expect(() => scene.entities.add(item)).toThrow("add listener failed");
    expect(scene.store.get(item.id)).toBeUndefined();
    expect(scene.query(viewport)).toEqual([]);
    stop();
    scene.entities.add(item);
    expect(scene.explain("tile", item.id).target).toBe("Tile");
  });

  it("preserves a replacement inserted by the failing listener", (): void => {
    const { scene } = graph;
    const item = { ...shape, id: "same", entityType: Tile };
    const stop = scene.store.subscribe(({ type }) => {
      if (type !== "add") return;
      stop();
      scene.entities.delete({ id: item.id });
      scene.entities.add({ ...item, x: 7 });
      throw new Error("original add failed");
    });
    expect(() => scene.entities.add(item)).toThrow("original add failed");
    expect(scene.store.get(item.id)?.x).toBe(7);
    expect(scene.explain("tile", item.id).target).toBe("Tile");
    scene.entities.delete({ id: item.id });
    expect(scene.store.get(item.id)).toBeUndefined();
  });

  it("reuses tags at the same address until their writer clears them", (): void => {
    const { scene } = graph;
    const active = defineTag("active");
    const item = { ...shape, id: "child", entityType: Tile };
    scene.styles.add([{ target: Tile, tags: [active], style: { opacity: 0.4 } }]);
    scene.tags.set(active, { tile: [item.id] });
    scene.entities.add({ ...item, id: "parent" });
    scene.entities.add({ ...item, parent: "parent" });
    scene.entities.delete({ id: "parent" });
    scene.entities.add(item);
    expect(scene.explain("tile", item.id).style?.opacity).toBe(0.4);
    scene.entities.delete({ id: item.id });
    scene.tags.delete(active, { tile: [item.id] });
    scene.entities.add(item);
    expect(scene.explain("tile", item.id).style?.opacity).toBeUndefined();
  });

  it("rolls back a failed initial style binding and allows the id to be reused", (): void => {
    const { scene } = graph;
    const remove = scene.styles.add([
      {
        target: Tile,
        style: () => {
          throw new Error("invalid style");
        },
      },
    ]);
    const item = { ...shape, id: "retry", entityType: Tile };
    expect(() => scene.entities.add(item)).toThrow("invalid style");
    expect(scene.query(viewport)).toEqual([]);
    remove();
    scene.entities.add(item);
    expect(scene.explain("tile", "retry").target).toBe("Tile");
  });

  it("draws untyped data and warns once per scene in development", (): void => {
    const warn = jest.spyOn(console, "warn").mockImplementation((): void => {});
    try {
      graph.scene.entities.add({ ...shape, id: "one" });
      graph.scene.entities.add({ ...shape, id: "two" });
      expect(graph.scene.query(viewport).map(({ id }) => id)).toEqual(["one", "two"]);
      const messages = warn.mock.calls.map(([message]) => String(message));
      expect(messages.filter((message) => message.includes("entityType"))).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });
});
