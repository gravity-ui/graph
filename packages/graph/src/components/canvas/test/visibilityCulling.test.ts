import { Graph } from "../../../graph";
import { globalScheduler } from "../../../lib/Scheduler";
import { selectedTag } from "../../../services/tags/builtinTags";
import { TBlockId } from "../../../store/block/Block";
import { Anchor } from "../anchors";
import { Block, TBlock } from "../blocks/Block";
import { BlockConnection } from "../connections/BlockConnection";

const block = (id: string, x: number, y: number): TBlock => ({
  id,
  is: "Block",
  name: id,
  x,
  y,
  width: 100,
  height: 100,
  anchors: [],
});

function frames(count = 1): void {
  for (let i = 0; i < count; i++) globalScheduler.performUpdate();
}

class ObservedBlock extends Block {
  public preparations = 0;
  protected override onPrepared(): void {
    this.preparations++;
  }
}

describe("Visibility culling of graph components", () => {
  let graph: Graph;

  const view = (id: TBlockId): ObservedBlock => {
    const component = graph.rootStore.blocksList.getBlockState(id)?.getViewComponent();
    if (!(component instanceof ObservedBlock)) throw new Error(`no view for ${String(id)}`);
    return component;
  };

  /** Camera showing the world rect [x, x + 1000] x [y, y + 800] at scale 1. */
  const lookAt = (x: number, y: number): void => {
    graph.cameraService.set({ x: -x, y: -y, scale: 1 });
  };

  beforeEach(() => {
    graph = new Graph({ settings: { blockComponents: { Block: ObservedBlock } } }, document.createElement("div"));
    graph.setEntities({
      blocks: [block("near", 100, 100), block("far", 50_000, 50_000)],
      connections: [{ id: "near-far", sourceBlockId: "near", targetBlockId: "far" }],
    });
    graph.start();
    frames(2);
    // The jsdom root has no size; give the camera a 1000x800 viewport after the layers attached.
    graph.cameraService.resize({ width: 1000, height: 800 });
    lookAt(0, 0);
    frames(3);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    graph.unmount();
  });

  it.each([true, false])(
    "draws the near component without preparing unchanged views when viewportCulling is %s",
    (enabled) => {
      graph.updateSettings({ viewportCulling: enabled });
      frames(2);
      const near = view("near"),
        far = view("far");
      const prepared = [near.preparations, far.preparations];
      graph.getGraphLayer().performRender();
      frames(3);

      expect([near.preparations, far.preparations]).toEqual(prepared);
      expect(near.isRendered()).toBe(true);
      expect(far.isRendered()).toBe(false);
      const ids = graph.scene.store.query({ minX: 0, minY: 0, maxX: 1000, maxY: 800 }).map((element) => element.id);
      expect(ids).toContain(near.getSceneElementId());
      expect(ids).not.toContain(far.getSceneElementId());
    }
  );

  it("renders a component once the camera reaches it and stops when it leaves", () => {
    lookAt(49_800, 49_800);
    frames(2);
    expect(view("far").isRendered()).toBe(true);
    expect(view("near").isRendered()).toBe(false);

    lookAt(0, 0);
    frames(2);
    expect(view("far").isRendered()).toBe(false);
    expect(view("near").isRendered()).toBe(true);
  });

  it("updates selection and visual order out of view", () => {
    graph.api.selectBlocks(["far"], true);
    frames(2);

    expect(view("far").connectedState.isSelected()).toBe(true);
    expect(graph.scene.tags.peekOf("block", "far").has(selectedTag)).toBe(true);
    expect(graph.scene.compareOrder(view("far"), view("near"))).toBeGreaterThan(0);
    expect(view("far").isRendered()).toBe(false);
  });

  it("keeps out-of-view components hittable", () => {
    expect(graph.getElementOverPoint({ x: 50_050, y: 50_050 })).toBe(view("far"));
    expect(graph.getElementsOverRect({ x: 49_000, y: 49_000, width: 2000, height: 2000 }, [Block])).toEqual([
      view("far"),
    ]);
  });

  it("keeps a visible connection attached to a block out of view", () => {
    const connection = graph.rootStore.connectionsList.getConnectionState("near-far")?.getViewComponent();
    expect(connection).toBeInstanceOf(BlockConnection);

    graph.api.updateBlock({ id: "far", x: 60_000, y: 70_000 });
    frames(2);

    expect(connection?.connectionPoints?.[1]).toEqual({ x: 60_000, y: 70_050 });
    expect(view("far").isRendered()).toBe(false);
  });

  it("draws visible anchors outside their off-screen block's bounds", () => {
    // 20 anchors are 40 primitives under one block: they fit the depth's adaptive width, so no limit is reported.
    const error = jest.spyOn(console, "error");
    graph.setEntities({
      blocks: [
        {
          ...block("overflow", 100, -400),
          anchors: Array.from({ length: 20 }, (_, i) => ({ id: `a${i}`, blockId: "overflow", type: "OUT" })),
        },
        block("far", 50_000, 50_000),
      ],
      connections: [],
    });
    graph.cameraService.set({ x: 0, y: 0, scale: 0.5 });
    frames(8);
    const anchor = view("overflow").getAnchor("a15");
    expect(anchor?.getPosition()).toEqual({ x: 200, y: 168 });

    graph.getGraphLayer().performRender();
    frames(3);

    expect(view("overflow").isRendered()).toBe(false);
    const anchorElement = anchor?.getSceneElementId() ?? "";
    expect(graph.scene.store.get(anchorElement)?.x).toBe(200);
    const viewport = { minX: 0, minY: 0, maxX: 2000, maxY: 1600 };
    expect(graph.scene.store.query(viewport).map((element) => element.id)).toContain(anchorElement);
    expect(graph.getElementOverPoint({ x: 200, y: 168 }, [Anchor])).toBe(anchor);
    expect(graph.scene.store.childrenOf(view("overflow").getSceneElementId())).toHaveLength(20);
    expect(error).not.toHaveBeenCalled();
  });

  it("keeps point and rectangle queries consistent for anchors outside the viewport", () => {
    graph.api.updateBlock({ id: "far", anchors: [{ id: "out", blockId: "far", type: "OUT" }] });
    // The camera shows the block once, so it creates its anchor, and leaves it again.
    lookAt(49_800, 49_800);
    frames(3);
    lookAt(0, 0);
    frames(5);
    const anchor = view("far").getAnchor("out");
    expect(anchor).toBeInstanceOf(Anchor);
    const prepared = view("far").preparations;

    graph.getGraphLayer().performRender();
    frames(3);

    expect(view("far").preparations).toBe(prepared);
    const rect = { x: 50_099, y: 50_087, width: 2, height: 2 };
    // Scale 1 is the detailed level: without an HTML view the stock anchor is not shown, so neither query finds it
    // and the point finds its block.
    expect(graph.getElementsOverRect(rect, [Anchor])).toEqual([]);
    expect(graph.getElementOverPoint({ x: 50_100, y: 50_088 }, [Anchor])).toBeUndefined();
    expect(graph.getElementOverPoint({ x: 50_100, y: 50_088 }) === view("far")).toBe(true);
    // The schematic level shows it: both queries find it there (no frame runs in between).
    graph.cameraService.set({ scale: 0.5 });
    expect(graph.getElementsOverRect(rect, [Anchor])).toContain(anchor);
    expect(graph.getElementOverPoint({ x: 50_100, y: 50_088 }, [Anchor])).toBe(anchor);
    expect(view("far").preparations).toBe(prepared);
  });
});
