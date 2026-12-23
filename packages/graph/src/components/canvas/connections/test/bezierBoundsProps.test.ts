import { Graph } from "../../../../graph";
import type { Component } from "../../../../lib/scene/Component";
import { TConnection } from "../../../../store/connection/ConnectionState";
import { BlockConnection, TConnectionProps } from "../BlockConnection";
import { MultipointConnection } from "../MultipointConnection";

import { mountLine } from "./mountLine";

const baseProps: TConnectionProps = {
  id: "c",
  useBezier: true,
  bezierDirection: "horizontal",
  useTightBezierBounds: true,
  showConnectionArrows: true,
  showConnectionLabels: false,
};

type TBBox = readonly [number, number, number, number];

interface ITestView extends Component {
  refresh(): void;
  bounds(): TBBox;
  applyProps<K extends keyof TConnectionProps>(nextProps: Pick<TConnectionProps, K>): void;
}

type TTestViewConstructor = typeof TestConnection | typeof TestMultipointConnection;

class TestConnection extends BlockConnection<TConnection> implements ITestView {
  public refresh(): void {
    this.updatePoints();
  }

  public bounds(): TBBox {
    return this.getBBox();
  }

  public applyProps<K extends keyof TConnectionProps>(nextProps: Pick<TConnectionProps, K>): void {
    this.setProps(nextProps);
    this.runtime.applyNow(this, 1);
  }
}

class TestMultipointConnection extends MultipointConnection implements ITestView {
  public refresh(): void {
    this.updatePoints();
  }

  public bounds(): TBBox {
    return this.getBBox();
  }

  public applyProps<K extends keyof TConnectionProps>(nextProps: Pick<TConnectionProps, K>): void {
    this.setProps(nextProps);
    this.runtime.applyNow(this, 1);
  }
}

function createGraph(): Graph {
  const graph = new Graph({ connections: [{ id: "c", sourcePortId: "s", targetPortId: "t" }] });
  const state = graph.connections.getConnectionState("c");
  if (!state) throw new Error("Expected connection");
  // A reversed horizontal curve: legacy control-point bounds are wider than the tight curve bounds.
  state.$sourcePortState.value.updatePort({ x: 700, y: 100, lookup: false });
  state.$targetPortState.value.updatePort({ x: 0, y: 350, lookup: false });
  return graph;
}

function createView(View: TTestViewConstructor, props: TConnectionProps): ITestView {
  const graph = createGraph();
  const view = mountLine(graph, View.create(props));
  view.refresh();
  return view;
}

function getBBox(View: TTestViewConstructor, props: TConnectionProps): TBBox {
  const view = createView(View, props);
  const bBox = view.bounds();
  view.runtime.unmount(view);
  return bBox;
}

describe.each([
  ["BlockConnection", TestConnection],
  ["MultipointConnection without points", TestMultipointConnection],
])("%s", (_name, View: TTestViewConstructor) => {
  it("recomputes bounds with the next useTightBezierBounds value", () => {
    const tightBBox = getBBox(View, baseProps);
    const legacyBBox = getBBox(View, { ...baseProps, useTightBezierBounds: false });
    expect(legacyBBox).not.toEqual(tightBBox);

    const view = createView(View, baseProps);
    expect(view.bounds()).toEqual(tightBBox);

    view.applyProps({ useTightBezierBounds: false });
    expect(view.bounds()).toEqual(legacyBBox);

    view.applyProps({ useTightBezierBounds: true });
    expect(view.bounds()).toEqual(tightBBox);
    view.runtime.unmount(view);
  });
});

it("keeps the next showConnectionArrows value when bounds mode changes in the same update", () => {
  const graph = createGraph();
  const view = mountLine(graph, TestConnection.create(baseProps));
  view.refresh();
  const { store } = graph.scene;
  const elementId = view.getSceneKey()?.elementId ?? "";
  const drawnParts = () => store.get(elementId)?.primitives.map(({ part }) => part);
  expect(drawnParts()).toEqual(["line", "arrow"]);

  let publishedArrow = false;
  const unsubscribe = store.subscribe(({ element }) => {
    if (element.id === elementId && element.primitives.some(({ part }) => part === "arrow")) {
      publishedArrow = true;
    }
  });
  view.applyProps({ showConnectionArrows: false, useTightBezierBounds: false });
  unsubscribe();

  expect(publishedArrow).toBe(false);
  expect(drawnParts()).toEqual(["line"]);
  view.runtime.unmount(view);
});
