import { Component } from "../../../lib/scene/Component";
import type { Click, Drawing, Inputs } from "../../../lib/scene/Component";
import { Scene } from "../Scene";

class Button extends Component<{ label: string; note?: string; width?: number }, { count: number }> {
  public override readonly state = { count: 0 };
  public drawings = 0;
  public events: string[] = [];
  public changes: number[] = [];
  public run() {
    this.setState(({ count }) => ({ count: count + 1 }));
  }
  protected override onClick(event: Click) {
    expect(event.currentTarget).toBe(this);
    expect(event.target).toBe(this);
    event.stopPropagation();
    event.preventDefault();
    this.run();
  }
  protected override onPointerEnter() {
    this.events.push("enter");
  }
  protected override onPointerLeave() {
    this.events.push("leave");
  }
  protected override didUpdate(prev: Inputs<Button["props"], Button["state"]>) {
    this.changes.push(prev.state.count);
  }
  protected override shouldRebuildDrawing(
    prev: Inputs<Button["props"], Button["state"]>,
    next: Inputs<Button["props"], Button["state"]>
  ) {
    return prev.props.label !== next.props.label || prev.state.count !== next.state.count;
  }
  protected override hitBounds() {
    return { x: 2, y: 4, width: this.props.width ?? 20, height: 30 };
  }
  protected override buildDrawing(): Drawing {
    this.drawings++;
    return [{ kind: "rect", x: 2, y: 4, width: 20, height: 30, fill: this.state.count ? "#ff0000" : "#000000" }];
  }
}

class Panel extends Component<{ x: number; title: string }> {
  public notes: string[] = [];
  public nested = false;
  public get button() {
    const child = this.getChild("run");
    if (!(child instanceof Button)) throw Error("missing button");
    return child;
  }
  protected override position() {
    return { x: this.props.x, y: 100 };
  }
  protected override updateChildren() {
    return [Button.create({ label: this.props.title }, { key: "run" })];
  }
  protected override didMount() {
    this.notes.push("first " + this.button.drawings);
  }
  protected override didUpdate(prev: Inputs<Panel["props"], Panel["state"]>) {
    this.notes.push(prev.props.title + " " + this.button.props.label + " " + this.button.state.count);
    if (this.nested) this.button.run();
  }
}

test("a real scene with no Graph or CanvasContext publishes and picks children of a drawing-free owner", () => {
  const scene = new Scene();
  const panel = scene.mount(Panel.create({ x: 40, title: "Run" }));
  const parentClick = jest.fn(),
    bubble = jest.fn();
  panel.on("click", parentClick);
  panel.onChange(bubble);
  scene.flush();
  const child = panel.button;
  expect(panel.context).toEqual({});
  expect(panel.getSceneElementView()).toBeUndefined();
  expect(scene.store.size).toBe(1);
  expect(panel.notes).toEqual(["first 1"]);
  expect(scene.pick(45, 109)).toBe(child);
  expect(scene.pick(61, 133)).toBe(child);
  expect(scene.pick(61, 135)).toBeUndefined();
  expect(scene.move(45, 109)).toBe(child);
  scene.move(0, 0);
  expect(child.events).toEqual(["enter", "leave"]);
  const click = scene.click(45, 109);
  expect(click?.defaultPrevented).toBe(true);
  expect(click?.propagationStopped).toBe(true);
  expect(parentClick).not.toHaveBeenCalled();
  child.run();
  child.setProps({ note: "pending" });
  child.setProps((p) => ({ note: p.note + "!" }));
  expect(child.state.count).toBe(0);
  scene.flush();
  expect(child.props.note).toBe("pending!");
  expect(child.state.count).toBe(2);
  expect(child.getSceneElementView()?.primitives[0]).toMatchObject({ fill: "#ff0000" });
  expect(child.changes).toEqual([0]);
  expect(panel.notes).toHaveLength(1);
  expect(bubble).toHaveBeenCalledTimes(1);
  child.setProps({ width: 90 });
  scene.flush();
  expect(scene.pick(128, 109)).toBe(child);
  expect(child.drawings).toBe(2);
  panel.nested = true;
  panel.setProps({ x: 340 });
  panel.setProps({ title: "Go" });
  child.run();
  scene.flush();
  expect(panel.notes).toEqual(["first 1", "Run Go 3"]);
  expect(child.props).toEqual({ label: "Go" });
  expect(scene.pick(45, 109)).toBeUndefined();
  expect(scene.pick(345, 109)).toBe(child);
  expect(child.state.count).toBe(3);
  scene.flush();
  expect(child.state.count).toBe(4);
  expect(panel.notes).toHaveLength(2);
  scene.unmount(panel);
  scene.flush();
  expect(scene.store.size).toBe(0);
  expect(scene.pick(345, 109)).toBeUndefined();
  expect(child.isMounted()).toBe(false);
  scene.dispose();
});

test("a hit-only component needs no writer, a decoration needs no hit box", () => {
  const scene = new Scene();
  class Pad extends Component<{ width: number }> {
    protected override hitBounds() {
      return { x: 20, y: 10, width: this.props.width, height: 20 };
    }
  }
  class Paint extends Component {
    protected override buildDrawing(): Drawing {
      return [{ kind: "rect", x: 0, y: 0, width: 400, height: 400 }];
    }
  }
  const pad = scene.mount(Pad.create({ width: 20 }));
  const paint = scene.mount(Paint.create({}));
  scene.flush();
  expect(scene.store.size).toBe(1);
  expect(paint.getSceneElementView()).toBeDefined();
  expect(pad.getSceneElementView()).toBeUndefined();
  expect(scene.pick(60, 12)).toBeUndefined();
  pad.setProps({ width: 100 });
  scene.flush();
  expect(scene.pick(60, 12)).toBe(pad);
  scene.dispose();
});

test("cleanup runs once on success, immediate self-removal and retry; errors cannot break a sibling", () => {
  const scene = new Scene();
  const log: string[] = [];
  let failed = false;
  class Resource extends Component<{ id: string }> {
    protected override onMount() {
      const { id } = this.props;
      log.push("mount " + id);
      if (id === "self") this.runtime.unmount(this);
      if (id === "retry" && !failed) {
        failed = true;
        throw Error("retry");
      }
      return () => {
        log.push("stop " + id);
        if (id === "bad") throw Error("stop failed");
      };
    }
    protected override onUnmount() {
      log.push("remove " + this.props.id);
    }
  }
  const add = (id: string) => scene.mount(Resource.create({ id }));
  scene.unmount(add("cancelled"));
  add("self");
  add("retry");
  add("bad");
  add("last");
  expect(() => scene.flush()).toThrow("retry");
  scene.flush();
  expect(() => scene.dispose()).toThrow("stop failed");
  scene.dispose();
  expect(log).toEqual([
    "remove cancelled",
    "mount self",
    "remove self",
    "stop self",
    "mount retry",
    "mount bad",
    "mount last",
    "mount retry",
    "remove retry",
    "stop retry",
    "remove bad",
    "stop bad",
    "remove last",
    "stop last",
  ]);
});

test("placement, stacking and delegation across a layout-only owner chain", () => {
  class Row extends Component<{ reversed: boolean }> {
    protected override updateChildren() {
      return (this.props.reversed ? ["b", "a"] : ["a", "b"]).map((label) => Button.create({ label }, { key: label }));
    }
  }
  class Layout extends Component<{ x: number }> {
    protected override position() {
      return { x: this.props.x, y: 10 };
    }
    protected override shouldUpdateChildren() {
      return false;
    }
    protected override updateChildren() {
      return [Row.create({ reversed: false }, { key: "row" })];
    }
    public show(visible: boolean) {
      this.setVisibility(visible, { removeHitbox: false });
    }
  }
  const scene = new Scene();
  const outer = scene.mount(Layout.create({ x: 0 }));
  scene.flush();
  const row = outer.getChild("row");
  if (!(row instanceof Row)) throw Error("row");
  const a = row.getChild("a"),
    b = row.getChild("b");
  expect(scene.pick(5, 20)).toBe(b);
  outer.setProps({ x: 100 });
  scene.flush();
  expect(scene.pick(5, 20)).toBeUndefined();
  expect(scene.pick(105, 20)).toBe(b);
  expect(a?.getSceneElementView()?.x).toBe(100);
  row.setProps({ reversed: true });
  scene.flush();
  expect(scene.pick(105, 20)).toBe(a);
  expect(row.getChild("b")).toBe(b);
  outer.setRenderDelegated(true);
  scene.flush();
  expect(b?.isRendered()).toBe(false);
  outer.setRenderDelegated(false);
  scene.flush();
  expect(b?.isRendered()).toBe(true);
  outer.show(false);
  scene.flush();
  expect(scene.pick(105, 20)).toBeUndefined();
  outer.show(true);
  scene.flush();
  expect(scene.pick(105, 20)).toBe(a);
  scene.dispose();
});
test("no publication after self-removal and no retained child reference", () => {
  class Gone extends Component {
    protected override buildDrawing(): Drawing {
      this.runtime.unmount(this);
      return [{ kind: "rect", x: 0, y: 0, width: 20, height: 30 }];
    }
  }
  class Parent extends Component {
    protected override updateChildren() {
      return [Gone.create({}, { key: "gone" })];
    }
  }
  const scene = new Scene();
  const root = scene.mount(Parent.create({}));
  scene.flush();
  expect(scene.store.size).toBe(0);
  expect(root.getChildComponents()).toHaveLength(0);
  scene.dispose();
});
test("listener receives a pointer and two consistent coordinate spaces", () => {
  class Pad extends Component {
    protected override hitBounds() {
      return { x: 0, y: 0, width: 20, height: 30 };
    }
  }
  const scene = new Scene(),
    pad = scene.mount(Pad.create({}));
  scene.flush();
  const data: number[] = [];
  pad.on("click", (event) => {
    data.push(event.point.world.x, event.point.canvas.y, event.event.clientX, event.pointers[0].clientY);
  });
  scene.click(3, 5);
  expect(data).toEqual([3, 5, 3, 5]);
  scene.dispose();
});
test.each([true, false])("self-removal in a ref preserves sibling inputs on initial=%s", (initial) => {
  class Row extends Component<{ step: number }> {
    protected override updateChildren() {
      const step = this.props.step;
      return [
        Button.create(
          { label: "A" + step },
          { key: "a", ref: initial || step > 1 ? (v) => v.runtime.unmount(v) : undefined }
        ),
        Button.create({ label: "B" + step }, { key: "b", ref: "b" }),
      ];
    }
  }
  const scene = new Scene(),
    row = scene.mount(Row.create({ step: 1 }));
  scene.flush();
  const b = row.getChild("b");
  expect(row.getChildComponents()).toHaveLength(initial ? 1 : 2);
  row.setProps({ step: 2 });
  scene.flush();
  expect(row.getChild("a")).toBeUndefined();
  expect(row.getChildComponents()).toEqual([b]);
  expect(row.$.b).toBe(b);
  expect(b?.props.label).toBe("B2");
  scene.dispose();
});
test("a single drawn descendant inherits owner visibility and its own level mask", () => {
  class Dot extends Component {
    protected override schematic(): Drawing {
      return [{ kind: "rect", x: 0, y: 0, width: 20, height: 20 }];
    }
    protected override detailed(): Drawing {
      return [];
    }
  }
  class PanelOnly extends Component {
    protected override updateChildren() {
      return [Dot.create({}, { key: "pin" })];
    }
    public hide() {
      this.setVisibility(false, { removeHitbox: false });
    }
  }
  const scene = new Scene(),
    panel = scene.mount(PanelOnly.create({}));
  scene.flush();
  const pin = panel.getChild("pin");
  expect(scene.pick(5, 5)).toBe(pin);
  scene.$level.value = "detailed";
  expect(scene.pick(5, 5)).toBeUndefined();
  scene.$level.value = "schematic";
  panel.hide();
  scene.flush();
  expect(scene.pick(5, 5)).toBeUndefined();
  scene.dispose();
});
test("a failed cleanup during rollback cannot suppress the original failure or strand its neighbor", () => {
  const scene = new Scene(),
    stop = jest.fn(),
    failure = jest.spyOn(console, "error").mockImplementation(() => undefined);
  class Attempt extends Component {
    protected override onMount() {
      this.registerCleanup(() => {
        throw Error("cleanup");
      });
      this.registerCleanup(stop);
      throw Error("mount");
    }
  }
  scene.mount(Attempt.create({}));
  try {
    expect(() => scene.flush()).toThrow("mount");
    expect(failure).toHaveBeenCalledTimes(1);
    scene.dispose();
    expect(stop).toHaveBeenCalledTimes(1);
  } finally {
    failure.mockRestore();
  }
});

test("ref and retiring sibling can remove different children during replacement", () => {
  class Old extends Component {
    protected override onUnmount() {
      const neighbor = this.getParent()?.getChild("b");
      if (neighbor) this.runtime.unmount(neighbor);
    }
  }
  class Row extends Component<{ change: boolean }> {
    protected override updateChildren() {
      return [
        this.props.change
          ? Button.create({ label: "new" }, { key: "a", ref: (button) => button.runtime.unmount(button) })
          : Old.create({}, { key: "a" }),
        Button.create({ label: "b" }, { key: "b" }),
        Button.create({ label: this.props.change ? "C2" : "C" }, { key: "c" }),
      ];
    }
  }
  const scene = new Scene();
  const row = scene.mount(Row.create({ change: false }));
  scene.flush();
  const original = row.getChild("c");
  row.setProps({ change: true });
  scene.flush();
  expect(row.getChildComponents()).toEqual([original]);
  expect(original?.props.label).toBe("C2");
  scene.dispose();
});
