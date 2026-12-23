import { Graph } from "../../../../graph";
import { Component } from "../../../../lib/scene/Component";
import type { ComponentDispatchEvent } from "../../../../lib/scene/Component";
import type { ChildDescriptor } from "../../../../lib/scene/descriptors";
import { GraphEvent } from "../../../../services/events/GraphEvent";
import { hoverEvent } from "../../../../test/pointer";

let graph: Graph;
beforeEach(() => {
  graph = new Graph({}, document.createElement("div"));
  graph.start();
});
afterEach(() => graph.unmount());

class TestComponent extends Component<{ child?: ChildDescriptor; interactive?: boolean }> {
  protected override updateChildren(): ChildDescriptor[] {
    return this.props.child ? [this.props.child] : [];
  }
  public clearInteractive() {
    this.setProps({ interactive: undefined });
  }
  public readonly handled = jest.fn();
  protected handleEvent(event: ComponentDispatchEvent) {
    this.handled(event);
  }
}

function pair(kind: typeof TestComponent) {
  const parent = graph.scene.runtime.mount(kind.create({ child: kind.create({}, { key: "child" }) }));
  graph.scene.runtime.flush();
  const child = parent.getChild("child");
  if (!(child instanceof kind)) throw new Error("Missing mounted child");
  return { parent, child };
}

test("component listeners preserve identity, bubbling, objects and cleanup", () => {
  const { parent, child } = pair(TestComponent);
  const listener = jest.fn();
  const object = { handleEvent: jest.fn() };
  const remove = child.addEventListener("graph-component-change", listener);
  child.addEventListener("graph-component-change", listener);
  child.addEventListener("graph-component-change", object);
  parent.addEventListener("graph-component-change", parent);
  const event = GraphEvent.create("graph-component-change", child, {}, false);
  child.dispatchEvent(event);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(object.handleEvent).toHaveBeenCalledWith(event);
  expect(parent.handled).toHaveBeenCalledWith(event);
  remove();
  child.removeEventListener("graph-component-change", object);
  parent.removeEventListener("graph-component-change", parent);
  child.dispatchEvent(GraphEvent.create("graph-component-change", child, {}, false));
  expect(listener).toHaveBeenCalledTimes(1);
  expect(object.handleEvent).toHaveBeenCalledTimes(1);
});

test("a graph hover event reaches its listener, and none after unmount", () => {
  const { child } = pair(TestComponent);
  const listener = jest.fn();
  child.on("pointerenter", listener);
  const event = hoverEvent("pointerenter", child, new PointerEvent("pointermove"));
  child.dispatchEvent(event);
  expect(listener).toHaveBeenCalledWith(event);
  graph.scene.runtime.unmount(child);
  child.dispatchEvent(event);
  expect(listener).toHaveBeenCalledTimes(1);
});

test("events walk the parent chain; onDispatchedEvent sees them before listeners; stopping ends the walk", () => {
  const seen: string[] = [];
  class Hooked extends TestComponent {
    public name = "";

    protected override onDispatchedEvent(event: ComponentDispatchEvent): void {
      seen.push(`${this.name}:hook:${event.type}`);
    }
  }
  const { parent, child } = pair(Hooked);
  if (!(child instanceof Hooked) || !(parent instanceof Hooked)) throw new Error("Wrong class");
  parent.name = "parent";
  child.name = "child";
  parent.addEventListener("pointerenter", () => seen.push("parent:listener:pointerenter"));
  child.addEventListener("pointerleave", (event: ComponentDispatchEvent) => event.stopPropagation());
  child.dispatchEvent(hoverEvent("pointerenter", child));
  child.dispatchEvent(hoverEvent("pointerleave", child));
  expect(seen).toEqual([
    "child:hook:pointerenter",
    "parent:hook:pointerenter",
    "parent:listener:pointerenter",
    "child:hook:pointerleave",
  ]);
});

test("interactive defaults to true when omitted or cleared, while false stays false", () => {
  const component = graph.scene.runtime.mount(TestComponent.create({}));
  graph.scene.runtime.flush();
  expect(component.isInteractive()).toBe(true);
  component.setProps({ interactive: false });
  graph.scene.runtime.flush();
  expect(component.isInteractive()).toBe(false);
  component.clearInteractive();
  graph.scene.runtime.flush();
  expect(component.isInteractive()).toBe(true);
  expect(graph.scene.runtime.mount(TestComponent.create({ interactive: false })).isInteractive()).toBe(false);
});

test.each([true, { capture: true }] as const)("rejects graph-only capture on a component (%p)", (options) => {
  const component = graph.scene.runtime.mount(TestComponent.create({}));
  expect(() => {
    // @ts-expect-error JavaScript callers receive the same restriction at registration.
    component.on("pointerenter", () => {}, options);
  }).toThrow("capture");
});
