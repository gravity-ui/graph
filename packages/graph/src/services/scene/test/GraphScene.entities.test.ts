import { Graph } from "../../../graph";
import type { TScenePrimitive } from "../../../lib/scene/types";
import { defineTag } from "../../tags/defineTag";

class Tile {
  public static readonly entityType = "tile";
}

class OtherTile extends Tile {}

const viewport = { x: 0, y: 0, width: 100, height: 100 };
const primitives: readonly TScenePrimitive[] = [{ kind: "rect", x: 0, y: 0, width: 10, height: 10, part: "body" }];
const shape = { x: 0, y: 0, zIndex: 1, primitives };

describe("graph.scene.entities", (): void => {
  let graph: Graph;
  beforeEach((): void => {
    graph = new Graph({});
  });
  afterEach((): void => graph.unmount());

  it("uses the supplied class for rules, and its string address for tags and queries", (): void => {
    const active = defineTag("active");
    const focus = defineTag("focus");
    const { scene } = graph;
    scene.styles.add([
      { target: Tile, style: { parts: { body: { color: "red" } } } },
      { target: OtherTile, tags: [active], style: { parts: { body: { color: "green" } } } },
      { target: OtherTile, root: [focus], scope: { levels: ["minimalistic"] }, style: { dim: 0.5 } },
    ]);
    scene.entities.add({ ...shape, id: "plain", entityType: Tile });
    scene.entities.add({ ...shape, id: "other", entityType: OtherTile });
    const drawnStyle = () => scene.store.getStyles()[scene.store.ownStyleOf("other")];
    expect(drawnStyle().base?.body?.color).toBe("red");
    scene.tags.set(active, { tile: ["plain", "other"] });
    expect(drawnStyle().parts?.body?.color).toBe("green");
    expect(scene.store.getStyles()[scene.store.ownStyleOf("plain")].parts?.body?.color).toBeUndefined();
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
    scene.entities.add({ ...shape, id: "child", parent: "parent", childOrder: 3, entityType: OtherTile });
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
  });

  it("updates only the documented fields and derives bounds when primitives change", (): void => {
    const { scene } = graph;
    const add = { ...shape, id: "tile", entityType: Tile, hidden: true };
    scene.entities.add(add);
    const [before] = scene.query(viewport);
    const move = { id: "tile", x: 2, y: undefined, parent: "foreign", hidden: true, styleId: 999, order: 999 };
    scene.entities.update(move);
    expect(scene.query(viewport)[0]).toMatchObject({ ...before, x: 2 });
    scene.entities.update({ id: "tile", primitives: [{ kind: "rect", x: 50, y: 0, width: 5, height: 8 }] });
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
    expect(() => scene.entities.update({ id: "tile", x: 5 })).toThrow("not owned");
    expect(() => scene.entities.delete({ id: "tile" })).toThrow("not owned");
    scene.dispose();
    expect(scene.store.get("tile")).toBe(replacement);
    expect(scene.store.writerOf("tile")).toBe(otherOwner);
    expect(replacement.x).toBe(0);
  });

  it("checks a subtree before deleting a data parent with a component-owned descendant", (): void => {
    const { scene } = graph;
    scene.entities.add({ ...shape, id: "parent", entityType: Tile });
    scene.entities.add({ ...shape, id: "data-child", parent: "parent", entityType: Tile });
    const record = scene.store.add(
      { ...shape, id: "component", parent: "data-child", bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 } },
      {}
    );
    expect(() => scene.entities.delete({ id: "parent" })).toThrow("component is not owned");
    expect(scene.store.get("component")).toBe(record);
    expect(scene.query(viewport).map(({ id }) => id)).toEqual(["parent", "data-child", "component"]);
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
    expect(() => scene.entities.add({ ...shape, id: "retry", entityType: Tile })).toThrow("invalid style");
    expect(scene.query(viewport)).toEqual([]);
    remove();
    scene.entities.add({ ...shape, id: "retry", entityType: Tile });
    expect(scene.explain("tile", "retry").target).toBe("Tile");
  });

  it("draws untyped data and warns once per scene in development", (): void => {
    const warn = jest.spyOn(console, "warn").mockImplementation((): void => {});
    try {
      graph.scene.entities.add({ ...shape, id: "one" });
      graph.scene.entities.add({ ...shape, id: "two" });
      expect(graph.scene.query(viewport).map(({ id }) => id)).toEqual(["one", "two"]);
      expect(warn.mock.calls.filter(([message]): boolean => String(message).includes("entityType"))).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });
});
