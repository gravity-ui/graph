import { Graph } from "../../../graph";
import { globalScheduler } from "../../../lib/Scheduler";
import { Block } from "../blocks/Block";

function frames(): void {
  for (let i = 0; i < 3; i++) globalScheduler.performUpdate();
}

type TBlockComponents = NonNullable<NonNullable<ConstructorParameters<typeof Graph>[0]>["settings"]>["blockComponents"];

function mount(blockComponents: TBlockComponents, x: number): { graph: Graph; block: () => Block } {
  const container = document.createElement("div");
  Object.defineProperties(container, { clientWidth: { value: 1000 }, clientHeight: { value: 800 } });
  const graph = new Graph(
    {
      blocks: [{ id: "b", is: "custom", name: "b", x, y: 100, width: 100, height: 50, anchors: [] }],
      settings: { blockComponents },
    },
    container
  );
  graph.cameraService.set({ width: 1000, height: 800, x: 0, y: 0, scale: 1 });
  graph.start();
  frames();
  return {
    graph,
    block: () => {
      const view = graph.blocks.getBlockState("b")?.getViewComponent();
      if (!(view instanceof Block)) throw new Error("Missing block view");
      return view;
    },
  };
}

describe("extension contract for custom components", () => {
  it("lets a subclass suppress scene publication on screen and then resume", () => {
    class Vetoed extends Block {
      public allowed = false;
      protected override isSceneHidden(): boolean {
        return !this.allowed || super.isSceneHidden();
      }
    }
    const { graph, block } = mount({ custom: Vetoed }, 100);
    try {
      const view = block();
      if (!(view instanceof Vetoed)) throw new Error("Missing custom block");
      expect(view.isRendered()).toBe(false);
      expect(view.getSceneElementView()?.hidden).toBe(true);
      view.allowed = true;
      view.performRender();
      frames();
      expect(view.isRendered()).toBe(true);
      expect(view.getSceneElementView()?.hidden).toBe(false);
      expect(graph.getElementOverPoint({ x: 125, y: 110 }, [Block])).toBe(view);
    } finally {
      graph.unmount();
    }
  });

  it("prepares offscreen work with a custom hook and no super call", () => {
    class Logged extends Block {
      public prepared = 0;
      protected override onPrepared(): void {
        this.prepared++;
      }
    }
    const { graph, block } = mount({ custom: Logged }, 5000);
    try {
      const view = block();
      if (!(view instanceof Logged)) throw new Error("Missing custom block");
      view.prepared = 0;
      graph.api.updateBlock({ id: "b", x: 5100 });
      view.performRender();
      frames();
      expect(view.prepared).toBe(1);
      expect(view.isRendered()).toBe(false);
      expect(view.getSceneElementView()?.x).toBe(5100);
      expect(graph.getElementOverPoint({ x: 5125, y: 110 }, [Block])).toBe(view);
      expect(graph.getElementOverPoint({ x: 5025, y: 110 }, [Block])).toBeUndefined();
      graph.cameraService.set({ x: -5000 });
      frames();
      expect(view.isRendered()).toBe(true);
    } finally {
      graph.unmount();
    }
  });
});
