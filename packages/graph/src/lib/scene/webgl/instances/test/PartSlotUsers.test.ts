import { SceneStore } from "../../../store/SceneStore";
import { PartSlotUsers } from "../PartSlotUsers";

const rect = (part: string) => ({ kind: "rect" as const, x: 0, y: 0, width: 10, height: 10, part });
const shared = () => 0;
const before = (name?: string) => (name === "fixed" ? 1 : 0);
const after = (name?: string) => (name === "new" ? 2 : before(name));

describe("local slot users", () => {
  it("only returns users of changed names, including previously unstyled parts, once per element", () => {
    const store = new SceneStore();
    const index = new PartSlotUsers();
    const add = (id: string, names: string[], row = 1) => {
      const element = store.add({
        id,
        x: 0,
        y: 0,
        zIndex: 1,
        bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
        primitives: names.map(rect),
      });
      element.styleId = row;
      index.bind(element, before, shared);
      return element;
    };
    add("unchanged", ["fixed"]);
    add("elsewhere", ["new"], 2);
    const changed = add("mixed", ["new", "fixed", "new", "other"]);
    expect([...index.changed(1, before, after)]).toEqual([changed]);
    expect([...index.changed(1, before, (name) => (name === "other" ? 3 : after(name)))]).toEqual([changed]);
    expect([...index.changed(1, before, before)]).toEqual([]);
    index.delete("mixed");
    expect([...index.changed(1, before, after)]).toEqual([]);
    index.clear();
    expect([...index.changed(2, before, after)]).toEqual([]);
  });

  it("moves an element on an equal-slot rebind and forgets replaced primitives", () => {
    const store = new SceneStore();
    const index = new PartSlotUsers();
    const element = store.add({
      id: "e",
      x: 0,
      y: 0,
      zIndex: 1,
      bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
      primitives: [rect("new")],
    });
    element.styleId = 1;
    index.bind(element, before, shared);
    element.styleId = 2;
    index.bind(element, before, shared);
    expect([...index.changed(1, before, after)]).toEqual([]);
    expect([...index.changed(2, before, after)]).toEqual([element]);
    store.update("e", { primitives: [rect("fixed")] });
    index.bind(element, after, shared);
    expect([...index.changed(2, before, after)]).toEqual([]);
    expect([...index.changed(2, after, shared)]).toEqual([element]);
    index.bind(element, shared, shared);
    expect(index.get("e")).toBeUndefined();
    expect([...index.changed(2, after, shared)]).toEqual([]);
  });
});
