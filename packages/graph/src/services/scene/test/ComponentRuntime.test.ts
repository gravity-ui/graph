import { frames } from "../../../components/canvas/blocks/test/utils/anchoredGraph";
import { Graph } from "../../../graph";
import { Component } from "../../../lib/scene/Component";
import type { ChildDescriptor } from "../../../lib/scene/descriptors";
import { pointerRoot } from "../../../test/pointer";

class Counter extends Component<{ size: number; note?: string }, { count: number }> {
  public override state = { count: 0 };
  public commits = 0;
  public readonly drawings: number[] = [];
  public bump() {
    this.setState((prev) => ({ count: prev.count + 1 }));
  }
  protected override onMount(): void {
    this.bump();
    this.bump();
  }
  protected override didMount(): void {
    this.bump();
  }
  protected override onPrepared(): void {
    this.commits++;
    this.drawings.push(this.props.size + this.state.count);
  }
}

class Panel extends Component<{ size: number; skip?: boolean }, { tick: number }> {
  public ready = false;
  public fail = false;
  public child() {
    return this.getChild("1") as Counter;
  }
  protected override didMount(): void {
    this.ready = this.child().drawings.length === 1;
  }
  protected shouldUpdateChildren(): boolean {
    return !this.props.skip;
  }
  protected override updateChildren(): ChildDescriptor[] {
    if (this.fail) throw new Error("descriptor");
    return [Counter.create({ size: this.props.size }, { key: 1, ref: "count" })];
  }
}

describe("component passes", () => {
  let graph: Graph;
  beforeEach(() => {
    graph = new Graph({}, pointerRoot());
    graph.start();
  });
  afterEach(() => graph.unmount());

  it.each([true, false])("applies pending state and owner inputs once, child first %s", (first) => {
    const runtime = graph.scene.runtime;
    const owner = runtime.mount(Panel.create({ size: 12 }));
    expect(owner.ready).toBe(false);
    frames(1);
    const child = owner.child();
    expect(child.state.count).toBe(2);
    expect(child.drawings).toEqual([14]);
    expect(owner.ready).toBe(true);
    expect(owner.$.count).toBe(child);
    expect(owner.getParent()).toBeUndefined();
    expect(child.getParent()).toBe(owner);
    if (first) child.bump();
    owner.setProps((old) => ({ size: old.size + 1 }));
    owner.setProps((old) => ({ size: old.size + 2 }));
    if (!first) child.bump();
    frames(1);
    expect(child.commits).toBe(2);
    expect(child.drawings).toEqual([14, 19]);
    owner.setProps({ skip: true, size: 45 });
    child.bump();
    frames(1);
    expect(child.drawings).toEqual([14, 19, 20]);
    runtime.unmount(owner);
  });

  it("keeps installed children, props and refs if a child rejects the batch with an error", () => {
    class Guard extends Component<{ size: number }> {
      public override validateProps(next: Readonly<{ size: number }>) {
        if (next?.size === 2) throw new Error("invalid input");
        return true;
      }
    }
    class Owner extends Component<{ size: number }> {
      protected override updateChildren(): ChildDescriptor[] {
        return [
          Guard.create({ size: this.props.size + 10 }, { key: 1, ref: "first" }),
          ...(this.props.size > 1 ? [Counter.create({ size: 3 }, { key: 3, ref: "third" })] : []),
          Guard.create({ size: this.props.size === 2 ? 2 : 1 }, { key: 2, ref: "last" }),
        ];
      }
    }
    const runtime = graph.scene.runtime;
    const owner = runtime.mount(Owner.create({ size: 1 }));
    runtime.flush();
    const first = owner.$.first;
    const last = owner.$.last;
    owner.setProps({ size: 2 });
    expect(() => runtime.flush()).toThrow("invalid input");
    expect(owner.$.first).toBe(first);
    expect(owner.$.last).toBe(last);
    expect(owner.getChild(3)).toBeUndefined();
    expect(owner.$.third).toBeUndefined();
    expect(first?.props).toEqual({ size: 11 });
    owner.setProps({ size: 3 });
    runtime.flush();
    expect(owner.$.third).toBeInstanceOf(Counter);
    expect(first?.props).toEqual({ size: 13 });
    expect(owner.getChild(2)).toBe(last);
    runtime.unmount(owner);
  });

  it("retries an interrupted child mount before notifying its parent", () => {
    let fail = true;
    const calls: string[] = [];
    const signal = jest.fn();
    class Child extends Component<{ n: number }> {
      protected override onMount() {
        this.on("graph-component-unmounted", signal);
        if (fail) {
          fail = false;
          throw new Error("mount");
        }
        calls.push("child" + this.props.n);
      }
    }
    class Owner extends Component<{ n: number }> {
      protected override updateChildren() {
        return [Child.create({ n: this.props.n }, { key: 1 }), Counter.create({ size: this.props.n }, { key: 2 })];
      }
      protected override didMount() {
        calls.push("parent");
      }
      protected override didUpdate() {
        calls.push("parent-update");
      }
    }
    const runtime = graph.scene.runtime;
    const root = runtime.mount(Owner.create({ n: 1 }));
    expect(() => runtime.flush()).toThrow("mount");
    root.setProps({ n: 2 });
    expect(calls).toEqual([]);
    runtime.flush();
    expect(calls).toEqual(["child2", "parent"]);
    expect(root.getChild(2)?.props.size).toBe(2);
    root.setProps({ n: 3 });
    runtime.flush();
    expect(calls).toEqual(["child2", "parent", "parent-update"]);
    runtime.unmount(root);
    expect(signal).toHaveBeenCalledTimes(1);
  });

  it("cancels before mount and recovers after a throwing description", () => {
    const runtime = graph.scene.runtime;
    const dead = runtime.mount(Panel.create({ size: 8 }));
    runtime.unmount(dead);
    const view = runtime.mount(Panel.create({ size: 9 }));
    frames(1);
    expect(dead.getChild(1)).toBeUndefined();
    view.fail = true;
    view.setProps({ size: 10 });
    expect(() => runtime.flush()).toThrow("descriptor");
    view.fail = false;
    view.setProps({ size: 11 });
    runtime.flush();
    expect(view.child().props.size).toBe(11);
    runtime.unmount(view);
  });
  it.each([0, 1, 3, 6, 64, 1000])("keeps the array only on a full match, %i children", (length) => {
    class List extends Component<{ ids: (number | string)[]; note?: string; ref?: string; fail?: boolean }> {
      public items() {
        return this.getChildComponents();
      }
      protected override updateChildren(): ChildDescriptor[] {
        const firstRef = this.props.fail
          ? () => {
              throw new Error("ref");
            }
          : this.props.ref;
        return this.props.ids.map((key, i) =>
          Counter.create(this.props.note ? { size: i, note: this.props.note } : { size: i }, {
            key,
            ref: i === 0 ? firstRef : undefined,
          })
        );
      }
    }
    const ids = Array.from({ length }, (_, i) => (i === 1 ? "__proto__" : i));
    const runtime = graph.scene.runtime;
    const owner = runtime.mount(List.create({ ids, ref: "old", note: "drop" }));
    const other = runtime.mount(List.create({ ids }));
    runtime.flush();
    const before = owner.items();
    expect(before).toHaveLength(length);
    if (length) expect(other.getChild(0)).not.toBe(owner.getChild("0"));
    owner.setProps({ ids: ids.map(String), note: undefined, ref: "new" });
    runtime.flush();
    expect(owner.items()).toBe(before);
    expect(owner.$.old).toBeUndefined();
    expect(owner.$.new).toBe(before[0]);
    if (length) {
      expect(before[0].props).not.toHaveProperty("note");
      owner.setProps({ ids: ["added", ...ids], fail: true });
      expect(() => runtime.flush()).toThrow("ref");
      expect(owner.items()).toBe(before);
      expect(owner.$.new).toBe(before[0]);
      owner.setProps({ ids: ids.slice().reverse(), fail: false });
      runtime.flush();
      expect(owner.items()[length - 1]).toBe(before[0]);
      expect(owner.getChild(0)).toBe(before[0]);
      expect(owner.$.new).toBe(before[length - 1]);
    }
    runtime.unmount(owner);
    runtime.unmount(other);
  });

  it("rejects normalized duplicate keys before delivering props, then accepts a valid list", () => {
    class List extends Component<{ ids: (number | string)[] }> {
      protected override updateChildren() {
        return this.props.ids.map((key, i) => Counter.create({ size: i }, { key }));
      }
    }
    const runtime = graph.scene.runtime;
    const report = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const list = runtime.mount(List.create({ ids: [0, 1] }));
      runtime.flush();
      const last = list.getChild(1);
      list.setProps({ ids: [1, "1"] });
      runtime.flush();
      expect(report).toHaveBeenCalledTimes(1);
      expect(last?.props.size).toBe(1);
      list.setProps({ ids: [1, 0] });
      runtime.flush();
      expect(list.getChild("1")).toBe(last);
      expect(last?.props.size).toBe(0);
    } finally {
      report.mockRestore();
    }
  });
  it("accepts a new update after a failing props hook and does not lose unrelated callbacks", () => {
    class Failing extends Counter {
      protected override layout(
        _prev: unknown,
        next: import("../../../lib/scene/Component").ChildInputs<Counter["state"], Counter["props"]>
      ) {
        if (next.props.size === 12) throw new Error("prop");
      }
    }
    const runtime = graph.scene.runtime;
    const broken = runtime.mount(Failing.create({ size: 1 }));
    const other = runtime.mount(Counter.create({ size: 2 }));
    runtime.flush();
    broken.setProps({ size: 12 });
    expect(() => runtime.flush()).toThrow("prop");
    broken.setProps({ size: 13 });
    runtime.flush();
    expect(broken.props.size).toBe(13);
    runtime.defer(broken, () => {
      throw new Error("observer");
    });
    runtime.defer(other, () => other.setProps({ size: 14 }));
    expect(() => runtime.flush()).toThrow("observer");
    runtime.flush();
    expect(other.props.size).toBe(14);
  });

  it("keeps ref writes for the next pass and cancels a staged child when the ref removes its owner", () => {
    const runtime = graph.scene.runtime;
    let cleaned = 0;
    class Child extends Counter {
      protected override onUnmount() {
        cleaned++;
      }
    }
    class List extends Component<{ n: number }> {
      protected override updateChildren(): ChildDescriptor[] {
        return [
          Child.create(
            { size: 1 },
            {
              key: this.props.n === 2 ? "other" : "child",
              ref: (v) => {
                if (this.props.n === 1) v.setProps({ note: "future" });
                if (this.props.n === 2) runtime.unmount(this);
              },
            }
          ),
        ];
      }
    }
    const list = runtime.mount(List.create({ n: 0 }));
    runtime.flush();
    list.setProps({ n: 1 });
    runtime.flush();
    expect(list.getChild("child")?.props.note).toBeUndefined();
    runtime.flush();
    expect(list.getChild("child")?.props.note).toBe("future");
    list.setProps({ n: 2 });
    runtime.flush();
    expect(cleaned).toBe(2);
    expect(list.getChild("other")).toBeUndefined();
  });
});
