import { Component } from "../../../lib/scene/Component";
import type { Drawing } from "../../../lib/scene/Component";
import { Scene } from "../Scene";
import type { TSceneLevel } from "../types";

type Levels = readonly TSceneLevel[];
const shape = Object.freeze({ kind: "rect", x: 1, y: 1, width: 15, height: 15, levelMask: 6 } as const);
const drawing = Object.freeze([shape]);

class Button extends Component<{ size: number }, { count: number }> {
  public override readonly state = { count: 0 };
  public log: string[] = [];
  public increment() {
    this.setState(({ count }) => ({ count: count + 1 }));
  }
  protected override onMount() {
    this.log.push("mount");
  }
  protected override didUpdate() {
    this.log.push("commit");
  }
  protected override buildDrawing(): Drawing {
    this.log.push(`draw ${this.props.size} ${this.state.count}`);
    return drawing;
  }
  protected override hitBounds() {
    return { x: 1, y: 1, width: this.props.size, height: 15 };
  }
  protected override onPointerEnter() {
    this.log.push("enter");
  }
  protected override onPointerLeave() {
    this.log.push("leave");
  }
  protected override onUnmount() {
    this.log.push("stop");
  }
}
class Panel extends Component<{ levels?: Levels; size: number; remove?: boolean }> {
  public button() {
    const child = this.getChild("run");
    if (!(child instanceof Button)) throw Error("missing");
    return child;
  }
  protected override updateChildren() {
    return this.props.remove ? [] : [Button.create({ size: this.props.size }, { lod: this.props.levels, key: "run" })];
  }
  public show(visible: boolean) {
    this.setVisibility(visible, { removeHitbox: false });
  }
}

test("a logical child applies hidden state and props once, with its own immutable output", () => {
  const scene = new Scene();
  const panel = scene.mount(Panel.create({ size: 10, levels: [] }));
  scene.flush();
  const child = panel.button();
  expect(child.log).toEqual(["mount"]);
  expect(scene.store.size).toBe(0);
  expect(scene.pick(4, 4)).toBeUndefined();
  child.increment();
  child.increment();
  panel.setProps({ size: 21, levels: ["detailed", "detailed"] });
  scene.flush();
  expect(child.log).toEqual(["mount", "commit"]);
  expect(child.state.count).toBe(2);
  expect(scene.store.size).toBe(0);
  child.increment();
  panel.setProps({ size: 25 });
  scene.$level.value = "detailed";
  scene.flush();
  expect(panel.button()).toBe(child);
  expect(child.log).toEqual(["mount", "commit", "draw 25 3", "commit"]);
  expect(scene.move(23, 4)).toBe(child);
  expect(child.log.at(-1)).toBe("enter");
  const output = child.getSceneElementView()?.primitives;
  expect(output?.[0].levelMask).toBe(4);
  expect(shape.levelMask).toBe(6);
  panel.setProps({ levels: ["detailed"] });
  scene.flush();
  expect(child.getSceneElementView()?.primitives).toBe(output);
  panel.setProps({ levels: [] });
  scene.flush();
  expect(child.getSceneElementView()?.primitives).toHaveLength(0);
  expect(scene.move(23, 4)).toBeUndefined();
  expect(child.log.at(-1)).toBe("leave");
  panel.setProps({ levels: undefined });
  scene.flush();
  expect(panel.button()).toBe(child);
  expect(child.getSceneElementView()?.primitives[0]).toBe(shape);
  expect(scene.pick(23, 4)).toBe(child);
  expect(child.log.filter((row) => row.startsWith("draw"))).toHaveLength(1);
  scene.unmount(panel);
  scene.flush();
  expect(child.log.at(-1)).toBe("stop");
  expect(scene.store.size).toBe(0);
  expect(scene.pick(23, 4)).toBeUndefined();
  scene.dispose();
});

test("inherited masks, independent hit levels, and owner visibility apply without camera subscriptions", () => {
  const scene = new Scene();
  class Pad extends Component {
    public static override hitLevels: Levels = ["minimalistic", "schematic"];
    protected override hitBounds() {
      return { x: 40, y: 20, width: 10, height: 10 };
    }
  }
  const pad = scene.mount(Pad.create({}, { lod: ["minimalistic", "detailed"] }));
  const panel = scene.mount(Panel.create({ size: 20, levels: ["minimalistic", "detailed"] }, { lod: ["detailed"] }));
  scene.flush();
  const button = panel.button();
  panel.show(false);
  scene.$level.value = "minimalistic";
  scene.flush();
  expect(scene.pick(44, 23)).toBe(pad);
  expect(scene.pick(4, 4)).toBeUndefined();
  scene.$level.value = "detailed";
  scene.flush();
  expect(scene.pick(44, 23)).toBeUndefined();
  expect(scene.store.size).toBe(0);
  panel.show(true);
  scene.flush();
  expect(scene.pick(4, 4)).toBe(button);
  expect(button.log).toEqual(["mount", "draw 20 0"]);
  scene.$level.value = "minimalistic";
  scene.flush();
  expect(scene.pick(4, 4)).toBeUndefined();
  expect(scene.pick(44, 23)).toBe(pad);
  scene.dispose();
});

test("a never shown child is released once, pending changes cannot reach its new namesake", () => {
  const scene = new Scene();
  const panel = scene.mount(Panel.create({ size: 10, levels: [] }));
  scene.flush();
  const old = panel.button();
  old.increment();
  panel.setProps({ remove: true });
  scene.flush();
  panel.setProps({ remove: false, levels: ["schematic"] });
  scene.flush();
  const current = panel.button();
  expect(current).not.toBe(old);
  expect(current.state.count).toBe(0);
  expect(scene.pick(3, 3)).toBe(current);
  scene.dispose();
  expect(old.log).toEqual(["mount", "stop"]);
  expect(current.log).toEqual(["mount", "draw 10 0", "stop"]);
});

test("late presentation preserves sibling order beneath an owner without drawing", () => {
  class Layer extends Component {
    protected override updateChildren() {
      return [Button.create({ size: 20 }, { lod: ["detailed"], key: "a" }), Button.create({ size: 20 }, { key: "b" })];
    }
  }
  const scene = new Scene();
  scene.$level.value = "minimalistic";
  const group = scene.mount(Layer.create({}, { lod: ["schematic", "detailed"] }));
  scene.flush();
  expect(scene.store.size).toBe(0);
  scene.$level.value = "schematic";
  scene.flush();
  const b = group.getChild("b");
  expect(scene.pick(4, 4)).toBe(b);
  scene.$level.value = "detailed";
  scene.flush();
  expect(scene.pick(4, 4)).toBe(b);
  scene.dispose();
});

test("disposal releases the pending index even if no subsequent frame runs", () => {
  const scene = new Scene();
  const panel = scene.mount(Panel.create({ size: 10, levels: ["detailed"] }));
  scene.flush();
  const button = panel.button();
  expect(scene.runtime.deferredViews).toBeDefined();
  scene.dispose();
  expect(button.log).toEqual(["mount", "stop"]);
  expect(scene.runtime.deferredViews).toBeUndefined();
});
