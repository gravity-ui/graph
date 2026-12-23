import { Graph, TGraphConfig } from "../../../graph";
import { globalScheduler } from "../../../lib/Scheduler";
import { Component, ComponentProps } from "../../../lib/scene/Component";
import { GraphComponent } from "../../../lib/scene/GraphComponent";
import { ChildDescriptor } from "../../../lib/scene/descriptors";
import { Layer, LayerProps } from "../../../services/Layer";
import { selectedTag } from "../../../services/tags/builtinTags";
import { Anchor, TAnchor, TAnchorClass, TAnchorProps } from "../anchors";
import { Block, TBlock } from "../blocks/Block";

/** Anchors are retained scene components: the frame never paints them, the scene draws their child elements. */
class TracedAnchor<T extends TAnchorProps = TAnchorProps> extends Anchor<T> {}

class TracedBlock extends Block {
  public preparations = 0;
  protected override onPrepared(): void {
    this.preparations++;
  }

  protected override getAnchorClass(): TAnchorClass {
    return TracedAnchor;
  }
}

type MarkerProps = ComponentProps & { id: string; x: number; y: number };

class Marker extends GraphComponent<MarkerProps> {
  public paints = 0;
  public preparations = 0;

  public override getEntityId() {
    return this.props.id;
  }

  protected override usesSceneLevels(): boolean {
    return false;
  }

  protected override layout(): void {
    const { x, y } = this.props;
    this.setHitBox(x, y, x + 20, y + 20);
  }

  protected override onPrepared(): void {
    this.preparations++;
    this.context.layer.performRender();
  }

  public paint(): void {
    this.context.ctx.fillRect(this.props.x, this.props.y, 20, 20);
    this.paints++;
  }
}

class CustomContainer extends Component<{ children: ChildDescriptor[] }> {
  protected override usesSceneLevels(): boolean {
    return false;
  }

  protected override updateChildren(): ChildDescriptor[] {
    return this.props.children;
  }
}

class CustomLayer extends Layer<LayerProps & { children: ChildDescriptor[] }> {
  private host?: CustomContainer;

  protected override afterInit(): void {
    super.afterInit();
    this.host = this.mountComponent(CustomContainer.create({ children: this.props.children }));
  }

  protected override unmountLayer(): void {
    this.host = undefined;
    super.unmountLayer();
  }

  protected override render(): void {
    super.render();
    for (const child of this.host?.getChildComponents() ?? []) {
      if (child instanceof Marker && child.isInViewport()) child.paint();
    }
  }
}

const block = (id: string, x: number, y: number, anchors: TAnchor[] = []): TBlock => ({
  id,
  is: "TracedBlock",
  name: id,
  x,
  y,
  width: 100,
  height: 100,
  anchors,
});

function frames(count = 1) {
  for (let i = 0; i < count; i++) globalScheduler.performUpdate();
}

describe("Viewport and hit testing through Graph", () => {
  let graph: Graph;

  function start(config: TGraphConfig = {}, ticks = 4) {
    const root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 1000 }, clientHeight: { value: 800 } });
    graph = new Graph({ ...config, settings: { blockComponents: { TracedBlock }, ...config.settings } }, root);
    graph.start();
    frames(ticks);
  }

  function view(id: string): TracedBlock {
    const result = graph.rootStore.blocksList.getBlockState(id)?.getViewComponent();
    if (!(result instanceof TracedBlock)) throw new Error(`Missing block ${id}`);
    return result;
  }

  function anchor(id: string, anchorId: string): TracedAnchor {
    const result = view(id).getAnchor(anchorId);
    if (!(result instanceof TracedAnchor)) throw new Error(`Missing anchor ${anchorId}`);
    return result;
  }

  afterEach(() => {
    graph?.unmount();
    jest.restoreAllMocks();
  });

  it("publishes offscreen ports and connection geometry on the first frame", () => {
    start(
      {
        blocks: [block("near", 100, 100), block("far", 50_000, 50_000, [{ id: "out", blockId: "far", type: "OUT" }])],
        connections: [{ id: "edge", sourceBlockId: "far", sourceAnchorId: "out", targetBlockId: "near" }],
      },
      1
    );

    // Anchors are created lazily: the offscreen block has no anchor component; it owns and positions the
    // anchor's port, so the connection keeps its endpoint.
    expect(view("far").getAnchor("out")).toBeUndefined();
    expect(view("far").getInputPort().getPoint()).toEqual({ x: 50_000, y: 50_050 });
    expect(view("far").requireAnchorPort("out").component).toBe(view("far"));
    expect(view("far").requireAnchorPort("out").getPoint()).toEqual({ x: 50_100, y: 50_088 });
    expect(graph.rootStore.connectionsList.getConnectionState("edge")?.getViewComponent()?.connectionPoints).toEqual([
      { x: 50_100, y: 50_088 },
      { x: 100, y: 150 },
    ]);
    expect(view("near").isRendered()).toBe(true);
    expect(view("far").preparations).toBe(1);
    expect(view("far").isRendered()).toBe(false);
    expect(graph.getElementOverPoint({ x: 130, y: 125 }, [Block])).toBe(view("near"));
    expect(graph.getElementOverPoint({ x: 50_030, y: 50_025 }, [Block])).toBe(view("far"));
  });

  it("drops an offscreen block's anchors when its anchor list changes, keeping connection endpoints current", () => {
    // In view first, so the block has created its anchor.
    start({
      blocks: [block("near", 100, 100), block("far", 400, 100, [{ id: "old", blockId: "far", type: "OUT" }])],
      connections: [{ id: "edge", sourceBlockId: "near", targetBlockId: "far" }],
    });
    const far = view("far");
    const oldAnchor = anchor("far", "old");
    const removed = jest.fn();
    const oldPort = far.requireAnchorPort("old");
    expect(oldPort.owner).toBe(oldAnchor);
    oldAnchor.onUnmounted(removed);
    graph.api.updateBlock({
      id: "far",
      x: 60_000,
      y: 70_000,
      anchors: [{ id: "new", blockId: "far", type: "OUT" }],
    });
    frames(4);

    expect(far.model).toMatchObject({ x: 60_000, y: 70_000 });
    expect(oldAnchor.isMounted()).toBe(false);
    expect(removed).toHaveBeenCalledTimes(1);
    expect(graph.connections.getPort(oldPort.id)).toBeUndefined();
    expect(graph.getElementOverPoint({ x: 500, y: 188 }, [Anchor])).toBeUndefined();
    // The new list is created lazily: no component while the block is offscreen, and the block positions the port.
    expect(far.getAnchor("new")).toBeUndefined();
    expect(far.requireAnchorPort("new").component).toBe(far);
    expect(far.requireAnchorPort("new").getPoint()).toEqual({ x: 60_100, y: 70_088 });
    // The block-point connection follows the block.
    expect(
      graph.rootStore.connectionsList.getConnectionState("edge")?.getViewComponent()?.connectionPoints?.[1]
    ).toEqual({
      x: 60_000,
      y: 70_050,
    });
    expect(far.isRendered()).toBe(false);

    const port = far.getInputPort();
    graph.setEntities({ blocks: [], connections: [] });
    frames(3);
    expect(far.isEntityAvailable()).toBe(false);
    expect(graph.rootStore.connectionsList.getPort(port.id)).toBeUndefined();
    expect(graph.getElementsOverRect({ x: 59_000, y: 69_000, width: 2000, height: 2000 }, [Block, Anchor])).toEqual([]);
  });

  it("paints a visible anchor without painting its offscreen parent", () => {
    class OverflowBlock extends TracedBlock {
      public getAnchorPosition() {
        return { x: 100, y: 5100 };
      }
    }
    start({
      blocks: [block("overflow", 100, -5000, [{ id: "out", blockId: "overflow", type: "OUT" }])],
      settings: { blockComponents: { TracedBlock: OverflowBlock } },
    });

    expect(anchor("overflow", "out").getPosition()).toEqual({ x: 200, y: 100 });
    expect(
      graph.scene.store.query({ minX: 190, minY: 90, maxX: 210, maxY: 110 }).map((element) => element.id)
    ).toContain(anchor("overflow", "out").getSceneElementId());
    expect(view("overflow").isRendered()).toBe(false);
    expect(graph.getElementOverPoint({ x: 200, y: 100 }, [Anchor])).toBe(anchor("overflow", "out"));
  });

  it("keeps world point and rectangle hits consistent in a skipped branch before and after an update", () => {
    start({ blocks: [block("far", 50_000, 50_000, [{ id: "out", blockId: "far", type: "OUT" }])] });
    // The camera shows the block once, so it creates its anchor, and leaves it again.
    graph.cameraService.set({ x: -49_900 * 0.5, y: -49_900 * 0.5 });
    frames(3);
    graph.cameraService.set({ x: 0, y: 0 });
    frames(3);
    const target = anchor("far", "out");
    const prepared = view("far").preparations;
    graph.getGraphLayer().performRender();
    frames(2);
    expect(view("far").preparations).toBe(prepared);

    for (const [x, y] of [
      [50_000, 50_000],
      [60_000, 70_000],
    ]) {
      graph.api.updateBlock({ id: "far", x, y });
      frames(3);
      expect(graph.getElementOverPoint({ x: x + 100, y: y + 88 }, [Anchor])).toBe(target);
      expect(graph.getElementsOverRect({ x: x + 99, y: y + 87, width: 2, height: 2 }, [Anchor])).toEqual([target]);
      expect(graph.getElementOverPoint({ x: x + 50, y: y + 50 }, [Block])).toBe(view("far"));
      expect(graph.getElementsOverRect({ x: x + 49, y: y + 49, width: 2, height: 2 }, [Block])).toEqual([view("far")]);
    }
    expect(graph.getElementOverPoint({ x: 50_100, y: 50_088 }, [Anchor])).toBeUndefined();
  });

  it("raises a selected block that has never been painted above overlapping offscreen siblings", () => {
    start({ blocks: [block("first", 50_000, 50_000), block("second", 50_000, 50_000)] });
    expect(view("first").isRendered()).toBe(false);
    expect(view("second").isRendered()).toBe(false);
    expect(graph.getElementOverPoint({ x: 50_050, y: 50_050 }, [Block])).toBe(view("second"));

    graph.api.selectBlocks(["first"], true);
    frames(3);

    expect(view("first").connectedState.isSelected()).toBe(true);
    expect(graph.scene.tags.peekOf("block", "first").has(selectedTag)).toBe(true);
    expect(graph.scene.compareOrder(view("first"), view("second"))).toBeGreaterThan(0);
    expect(graph.getElementOverPoint({ x: 50_050, y: 50_050 }, [Block])).toBe(view("first"));
    expect(view("first").isRendered()).toBe(false);
  });

  it("culls nested markers on a separate layer canvas and processes offscreen props", () => {
    start();
    const markers = new Map<string, Marker>();
    const layer = graph.addLayer(CustomLayer, {
      canvas: { zIndex: 5 },
      children: ["near", "far"].map((id) =>
        Marker.create(
          { id, x: id === "near" ? 100 : 50_000, y: 100 },
          { key: id, ref: (marker) => markers.set(id, marker) }
        )
      ),
    });
    frames(4);
    const near = markers.get("near");
    const far = markers.get("far");
    if (!near || !far) throw new Error("Missing custom markers");
    expect(far.isMounted()).toBe(true);
    expect(far.paints).toBe(0);
    expect(far.isInViewport()).toBe(false);
    expect(near.context.canvas).toBe(layer.getCanvas());
    expect(near.context.canvas === graph.getGraphLayer().getCanvas()).toBe(false);
    expect(near.getParent()).toBeInstanceOf(CustomContainer);
    const prepared = far.preparations;
    near.paints = 0;
    layer.performRender();
    frames(2);
    expect(near.paints).toBeGreaterThan(0);
    expect(far.preparations).toBe(prepared);

    far.setProps({ x: 200 });
    frames(3);
    expect(far.props.x).toBe(200);
    expect(far.paints).toBeGreaterThan(0);
    expect(far.preparations).toBe(prepared + 1);
    expect(far.isInViewport()).toBe(true);
    expect(graph.getElementOverPoint({ x: 210, y: 110 }, [Marker])).toBe(far);
    expect(graph.getElementOverPoint({ x: 50_010, y: 110 }, [Marker])).toBeUndefined();
    expect(far.getSceneElementView()).toBeUndefined();

    far.setProps({ x: 300 });
    graph.detachLayer(layer);
    frames(2);
    expect(far.isMounted()).toBe(false);
    expect(far.preparations).toBe(prepared + 1);
    expect(graph.getElementsOverRect({ x: 0, y: 0, width: 400, height: 200 }, [Marker])).toEqual([]);
    graph.attachLayer(layer);
    frames(3);
    const replacement = markers.get("near");
    expect(replacement?.isMounted()).toBe(true);
    expect(replacement === near).toBe(false);
    expect(graph.getElementOverPoint({ x: 110, y: 110 }, [Marker])).toBe(replacement);
    expect(graph.getElementOverPoint({ x: 310, y: 110 }, [Marker])).toBeUndefined();
  });

  it("begins painting when the camera arrives and stops again when it leaves", () => {
    start({ blocks: [block("far", 50_000, 50_000)] });
    const far = view("far");
    expect(far.isRendered()).toBe(false);

    graph.cameraService.set({ x: -49_800, y: -49_800, scale: 1 });
    frames(3);
    expect(far.isRendered()).toBe(true);
    const drawing = far.getSceneElementView()?.primitives;
    expect(drawing?.length).toBeGreaterThan(0);

    graph.cameraService.set({ x: 0, y: 0, scale: 1 });
    frames(3);
    expect(far.isRendered()).toBe(false);
    expect(far.getSceneElementView()?.primitives).toBe(drawing);
    expect(graph.getElementOverPoint({ x: 50_050, y: 50_050 }, [Block])).toBe(far);
  });

  it("does not make a render request in one layer visit another layer's components", () => {
    start();
    const markers: Marker[] = [];
    const layers = [0, 1].map((id) =>
      graph.addLayer(CustomLayer, {
        canvas: { zIndex: 5 + id },
        children: [Marker.create({ id: String(id), x: 100, y: 100 }, { ref: (marker) => markers.push(marker) })],
      })
    );
    frames(4);
    markers.forEach((marker) => {
      marker.paints = 0;
    });
    const other = markers[1].preparations;

    layers[0].performRender();
    frames(1);

    expect(markers[0].paints).toBeGreaterThan(0);
    expect(markers[1].paints).toBe(0);
    expect(markers[1].preparations).toBe(other);
  });
});
