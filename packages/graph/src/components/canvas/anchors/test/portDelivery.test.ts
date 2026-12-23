import { Signal, batch, signal } from "@preact/signals-core";

import { Graph } from "../../../../graph";
import type { TScenePrimitive } from "../../../../lib/scene/types";
import { PortState } from "../../../../store/connection/port/Port";
import { pointerRoot } from "../../../../test/pointer";
import { Block } from "../../blocks/Block";
import { NEAR, anchored, frames } from "../../blocks/test/utils/anchoredGraph";
import { BlockConnection } from "../../connections/BlockConnection";
import { Anchor } from "../index";

function radius(port: PortState): number {
  const meta = port.meta;
  return meta && typeof meta === "object" && "radius" in meta && typeof meta.radius === "number" ? meta.radius : 3;
}

class Pin extends Anchor {
  public builds = 0;
  public preparations = 0;

  protected override onMount(): void {
    this.port.updatePort({ meta: { radius: 4, snapCondition: () => true } });
  }

  protected override schematic(): TScenePrimitive[] {
    this.builds++;
    return [{ kind: "circle", cx: 0, cy: 0, r: radius(this.port) }];
  }

  protected override onPrepared(): void {
    this.preparations++;
  }
}

class Card extends Block {
  protected override getAnchorClass() {
    return Pin;
  }
}

class Edge extends BlockConnection {
  protected override readConnectionPoints(): void {
    super.readConnectionPoints();
    if (this.connectionPoints) this.connectionPoints[0].x += radius(this.connectedState.$sourcePortState.peek());
  }
}

describe("anchor delivery through its mutable port", () => {
  let graph: Graph;

  function editor(external = false) {
    graph = new Graph(
      { settings: { useBlocksAnchors: true, blockComponents: { Block: Card }, connection: Edge } },
      pointerRoot()
    );
    graph.setEntities({
      blocks: [anchored("a", 80), anchored("b", 470)],
      connections: [{ id: "c", sourceBlockId: "a", sourceAnchorId: "out", targetBlockId: "b", targetAnchorId: "in" }],
    });
    if (external) {
      const initial = graph.connections.getConnectionState("c")?.$sourcePortState.peek();
      if (!initial) throw new Error("port");
      initial.$state = signal(initial.$state.peek());
    }
    graph.start();
    graph.cameraService.set({ x: 0, y: 0, scale: NEAR });
    frames(1);
    const block = graph.blocks.getBlockState("a")?.getViewComponent();
    const pin = block?.getAnchor("out");
    const line = graph.connections.getConnectionState("c")?.getViewComponent();
    if (!block || !(pin instanceof Pin) || !line) throw new Error("Missing scene input");
    function check(x: number, y: number, r: number) {
      expect(pin?.getSceneElementView()).toMatchObject({ x, y, primitives: [{ kind: "circle", r }] });
      expect(line?.connectionPoints?.[0]).toEqual({ x: x + r, y });
      expect(graph.getElementOverPoint({ x, y })).toBe(pin);
    }
    return { block, pin, port: pin.port, line, check };
  }

  afterEach(() => {
    graph.unmount();
    jest.restoreAllMocks();
  });

  it("applies mount hooks once and updates a custom drawing and line on metadata alone", () => {
    const { pin, port, check } = editor();
    check(280, 188, 4);
    frames(1);
    expect([pin.preparations, pin.builds]).toEqual([1, 1]);

    port.updatePort({ meta: { radius: 7 } });
    expect(port.meta).toMatchObject({ snapCondition: expect.any(Function) });
    frames(1);
    check(280, 188, 7);
    port.$state.value = { ...port.$state.peek(), meta: { radius: 6 } };
    frames(1);
    check(280, 188, 6);
    frames(1);
    expect([pin.preparations, pin.builds]).toEqual([3, 3]);
  });

  it("keeps the writable signal, batches public notifications and moves without rebuilding the drawing", () => {
    const { port, pin, check } = editor();
    const state = port.$state;
    expect(state).toBeInstanceOf(Signal);
    const xs: number[] = [];
    const stop = state.subscribe(({ x }) => xs.push(x));
    try {
      batch(() => {
        port.setPoint(310, 207);
        port.updatePort({ y: 212 });
        state.value = { id: port.id, x: 350, y: 217, meta: port.meta };
      });
      expect(xs).toEqual([280, 350]);
      frames(1);
      check(350, 217, 4);
      expect(graph.getElementOverPoint({ x: 280, y: 188 })).not.toBe(pin);
      port.setPoint(350, 217);
      state.value = state.peek();
      frames(1);
      expect([pin.preparations, pin.builds]).toEqual([2, 1]);
    } finally {
      stop();
    }
  });

  it("keeps both ends current if a public subscriber writes back or throws", () => {
    const { port, check } = editor();
    const stop = port.$state.subscribe(({ x }) => {
      if (x === 302) port.setPoint(327, 211);
      if (x === 360) throw new Error("client listener");
    });
    try {
      port.setPoint(302, 209);
      frames(1);
      check(327, 211, 4);
      expect(() => port.setPoint(360, 230)).toThrow("client listener");
      frames(1);
      check(360, 230, 4);
    } finally {
      stop();
    }
  });

  it("follows two delegates, equal-point retargeting, lookup and a saved local point", () => {
    const { pin, port, line, check } = editor();
    const middle = new PortState({ id: "middle", x: 0, y: 0 });
    const first = new PortState({ id: "first", x: 340, y: 234 });
    const second = new PortState({ id: "next", x: 340, y: 234 });
    middle.delegate(first);
    port.delegate(middle);
    frames(1);
    check(340, 234, 4);
    middle.delegate(second);
    frames(1);
    const count = pin.preparations;
    first.setPoint(399, 205);
    port.setPoint(300, 240);
    frames(1);
    expect(pin.preparations).toBe(count);
    second.$state.value = { ...second.$state.peek(), x: 375 };
    frames(1);
    check(375, 234, 4);
    second.updatePort({ lookup: true });
    frames(1);
    expect(line.connectionPoints).toBeUndefined();
    second.updatePort({ lookup: false });
    port.updatePort({ meta: { radius: 6 } });
    frames(1);
    check(375, 234, 6);
    port.undelegate();
    frames(1);
    check(300, 240, 6);
    const after = pin.preparations;
    second.setPoint(341, 219);
    frames(1);
    expect([pin.preparations, pin.builds]).toEqual([after, 2]);
  });

  it("drops the delegated subscription on handoff and release, and reattaches to the latest owner", () => {
    const { port, pin, block, check } = editor();
    const target = new PortState({ id: "source", x: 385, y: 285 });
    const subscribe = port.$point.subscribe.bind(port.$point);
    const stopped = jest.fn();
    jest.spyOn(port.$point, "subscribe").mockImplementation((fn) => {
      const stop = subscribe(fn);
      return () => {
        stop();
        stopped();
      };
    });
    port.delegate(target);
    frames(1);
    check(385, 285, 4);
    port.setOwner(block);
    expect(stopped).toHaveBeenCalledTimes(1);
    frames(1);
    expect(graph.getElementOverPoint({ x: 385, y: 285 })).not.toBe(pin);
    expect(pin.getSceneElementView()?.hidden).toBe(true);
    const count = pin.preparations;
    target.setPoint(350, 230);
    port.updatePort({ meta: { radius: 7 } });
    frames(1);
    expect(pin.preparations).toBe(count);
    port.setOwner(pin);
    frames(1);
    check(350, 230, 7);
    graph.setEntities({});
    frames(1);
    expect(stopped).toHaveBeenCalledTimes(2);
    expect(port.owner).toBeUndefined();
    expect(pin.isMounted()).toBe(false);
    target.setPoint(300, 222);
    port.$state.value = { ...port.$state.peek(), x: 370 };
    frames(1);
    expect(graph.scene.store.size).toBe(0);
  });

  it.each([true, false])("tracks local meta through a delegate with an external signal = %s", (external) => {
    const { port, check } = editor(external);
    port.delegate(new PortState({ id: "next", x: 330, y: 230 }));
    frames(1);
    port.updatePort({ meta: { radius: 7 } });
    frames(1);
    check(330, 230, 7);
  });

  it("restores the saved position before a failing public effect or another delegation", () => {
    const { port, check } = editor();
    const target = new PortState({ id: "target", x: 340, y: 230 });
    port.delegate(target);
    frames(1);
    port.setPoint(300, 240);
    const seen: number[] = [];
    const off = port.$point.subscribe((p) => {
      seen.push(p.x);
      if (p.x !== 340) throw new Error("listener");
    });
    expect(() => port.undelegate()).toThrow("listener");
    off();
    expect(seen).toEqual([340, 300]);
    frames(1);
    check(300, 240, 4);
    port.delegate(target);
    port.setPoint(310, 220);
    const again = port.$point.subscribe((p) => {
      if (p.x === 310) {
        port.delegate(target);
        port.setPoint(320, 210);
      }
    });
    port.undelegate();
    again();
    expect(port.isDelegated).toBe(true);
    port.undelegate();
    frames(1);
    check(320, 210, 4);
  });

  it("releases a delegated owner even if the restoration observer fails", () => {
    const { port, pin } = editor();
    const target = new PortState({ id: "other", x: 340, y: 230 });
    port.delegate(target);
    frames(1);
    const off = port.$state.subscribe((row) => {
      if (!row.meta) throw Error("restore");
    });
    const observed = jest.spyOn(console, "error").mockImplementation(() => undefined);
    let thrown = false;
    try {
      graph.blocks.getBlockState("a")?.updateAnchors([]);
      frames(1);
    } catch (error) {
      expect(String(error)).toContain("restore");
      thrown = true;
    } finally {
      off();
    }
    expect(thrown || observed.mock.calls.flat().some((error) => String(error).includes("restore"))).toBe(true);
    expect(port.owner).toBeUndefined();
    expect(pin.isMounted()).toBe(false);
    expect(graph.getElementOverPoint({ x: 340, y: 230 })).not.toBe(pin);
  });

  it("notifies selection after ownership and lookup agree, even on a throw or re-entry", () => {
    const { pin, port, line, check } = editor();
    pin.toggleSelected();
    expect(graph.selectionService.$selectedComponents.peek()).toContain(pin);
    const stop = graph.selectionService.$selectedComponents.subscribe((list) => {
      if (!list.includes(pin)) throw Error("selection");
    });
    try {
      expect(() => port.removeOwner()).toThrow("selection");
    } finally {
      stop();
    }
    expect(port.owner).toBeUndefined();
    expect(port.$state.peek().component).toBeUndefined();
    expect(port.lookup).toBe(true);
    frames(1);
    expect(line.connectionPoints).toBeUndefined();
    port.setOwner(pin);
    const again = graph.selectionService.$selectedComponents.subscribe((list) => {
      if (!list.includes(pin)) port.setOwner(pin);
    });
    try {
      port.removeOwner();
    } finally {
      again();
    }
    expect(port.owner).toBe(pin);
    expect(port.$state.peek().component).toBe(pin);
    expect(port.lookup).toBe(false);
    frames(1);
    check(280, 188, 4);
  });

  it("removes a detached target from Fit and restores it on handoff", () => {
    const { pin, port, block } = editor();
    const target = new PortState({ id: "left", x: -10000, y: 280 });
    port.delegate(target);
    frames(1);
    expect(graph.hitTest.getUsableRect().x).toBeLessThan(-9999);
    port.setOwner(block);
    frames(1);
    target.setPoint(340, 210);
    frames(1);
    expect(graph.hitTest.getUsableRect().x).toBeGreaterThan(-10);
    port.setOwner(pin);
    frames(1);
    expect(graph.getElementOverPoint({ x: 340, y: 210 })).toBe(pin);
  });
});
