import { Component } from "./Component";
import { globalScheduler } from "./Scheduler";

describe("Scheduler registration", () => {
  it("runs standalone component roots until they are unmounted", () => {
    const component = Component.mount(Component, {});
    const iterate = jest.spyOn(component, "iterate");
    globalScheduler.performUpdate();
    expect(iterate).toHaveBeenCalledTimes(1);

    Component.unmount(component);
    globalScheduler.performUpdate();
    expect(iterate).toHaveBeenCalledTimes(1);
  });

  it("skips a root unmounted earlier in the same frame", () => {
    const unmount = jest.fn();
    const remove = globalScheduler.addScheduler({ performUpdate: unmount });
    const component = Component.mount(Component, {});
    unmount.mockImplementation(() => Component.unmount(component));
    const iterate = jest.spyOn(component, "iterate");
    try {
      globalScheduler.performUpdate();
      expect(iterate).not.toHaveBeenCalled();
    } finally {
      remove();
    }
  });

  it("allows a callback to remove itself without skipping the next callback", () => {
    const first = jest.fn();
    const removeFirst = globalScheduler.addScheduler({ performUpdate: first });
    first.mockImplementation(removeFirst);
    const second = jest.fn();
    const removeSecond = globalScheduler.addScheduler({ performUpdate: second });
    try {
      globalScheduler.performUpdate();
      globalScheduler.performUpdate();
      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(2);
    } finally {
      removeSecond();
    }
  });
});
