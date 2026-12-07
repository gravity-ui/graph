import { Component } from "../Component";
import type { ChildDescriptor } from "../CoreComponent";
import { CoreComponent } from "../CoreComponent";

test("preserves paint order when a culled root runs a pending update during render", (): void => {
  const events: string[] = [];
  class Child extends Component {
    protected override render(): void {
      events.push("child");
    }
  }
  class Root extends Component {
    constructor() {
      super({});
      this.setChildrenCulling({ tileSize: 64, getViewport: (): undefined => undefined });
    }
    protected override updateChildren(): ChildDescriptor[] {
      return [Child.create({})];
    }
    protected override render(): void {
      events.push("root");
      if (events.length === 1) {
        this.performRender();
        CoreComponent.update(this);
        events.push("returned");
      }
    }
  }
  const root = CoreComponent.mount(Root);
  CoreComponent.update(root);
  expect(events).toEqual(["root", "root", "child", "root", "child", "returned"]);
  CoreComponent.unmount(root);
});
