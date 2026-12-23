import { Graph } from "../../../../graph";
import { globalScheduler } from "../../../../lib/Scheduler";
import type { TScenePrimitive } from "../../../../lib/scene/types";
import { Block } from "../../blocks/Block";

class CustomBlock extends Block {
  public sourceValue = 0;
  public snapshot = 0;
  public drawings: number[] = [];
  public allowPaint = true;
  public prepareGeometry?: () => void;

  public override isVisible(): boolean {
    return super.isVisible();
  }

  protected override onMount(): void {
    // This consumer deliberately defers reading its external store until the block comes into view.
    this.onGraphEvent("camera-change", () => this.performRender());
  }

  protected override layout(): void {
    this.prepareGeometry?.();
    if (this.isVisible() && this.snapshot !== this.sourceValue) {
      this.snapshot = this.sourceValue;
      this.invalidate();
    }
  }

  protected override isSceneHidden(): boolean {
    return !this.allowPaint || super.isSceneHidden();
  }

  protected override buildDrawing(): readonly TScenePrimitive[] {
    this.drawings.push(this.snapshot);
    return [
      {
        kind: "text",
        x: 0,
        y: 0,
        text: String(this.snapshot),
        size: 12,
        lineHeight: 14,
        width: 100,
        height: 20,
        family: "Arial",
      },
    ];
  }

  public visibleText(): string | undefined {
    const title = this.getSceneElementView()?.primitives[0];
    return this.isRendered() && title?.kind === "text" ? title.text : undefined;
  }
}

class InitiallySuppressedBlock extends CustomBlock {
  protected override onMount(): void {
    this.allowPaint = false;
  }
}

describe.each([true, false])("custom lifecycle with viewport culling %s", (enabled) => {
  let graph: Graph;
  let block: CustomBlock;

  const frame = () => globalScheduler.performUpdate();
  const lookAt = (x: number) => graph.cameraService.set({ x: -x, y: 0, scale: 1 });

  beforeEach(() => {
    graph = new Graph(
      {
        settings: {
          blockComponents: { custom: CustomBlock, suppressed: InitiallySuppressedBlock },
          viewportCulling: enabled,
        },
      },
      document.createElement("div")
    );
    graph.setEntities({
      blocks: [{ id: "custom", is: "custom", name: "custom", x: 100, y: 100, width: 100, height: 100, anchors: [] }],
      connections: [],
    });
    graph.start();
    frame();
    frame();
    graph.cameraService.resize({ width: 1000, height: 800 });
    lookAt(0);
    frame();
    frame();
    const view = graph.rootStore.blocksList.getBlockState("custom")?.getViewComponent();
    if (!(view instanceof CustomBlock)) throw new Error("Custom block was not mounted");
    block = view;
    expect(block.visibleText()).toBe("0");
    block.drawings.length = 0;
  });

  afterEach(() => graph.unmount());

  it("refreshes a deferred snapshot before the first paint after returning to the viewport", () => {
    lookAt(5000);
    frame();
    block.sourceValue = 7;
    block.performRender();
    frame();
    expect(block.snapshot).toBe(0);
    expect(block.visibleText()).toBeUndefined();

    lookAt(0);
    frame();
    expect(block.snapshot).toBe(7);
    expect(block.drawings).toEqual([7]);
    expect(block.visibleText()).toBe("7");
  });

  it("reads current visibility between frames before the next scene update", () => {
    lookAt(5000);
    expect(block.isVisible()).toBe(false);
    frame();
    lookAt(0);
    expect(block.isVisible()).toBe(true);
    block.setHitBox(6000, 100, 6100, 200);
    expect(block.isVisible()).toBe(false);
  });

  it("honors a custom scene visibility veto and lets the component resume later", () => {
    block.allowPaint = false;
    block.performRender();
    frame();
    expect(block.visibleText()).toBeUndefined();
    expect(block.isRendered()).toBe(false);

    block.allowPaint = true;
    block.performRender();
    frame();
    expect(block.visibleText()).toBe("0");
    expect(block.isRendered()).toBe(true);
  });

  it("uses geometry finalized during preparation for the same frame's paint gate", () => {
    block.setHitBox(6000, 100, 6100, 200);
    block.performRender();
    frame();
    expect(block.visibleText()).toBeUndefined();

    block.prepareGeometry = () => block.setHitBox(100, 100, 200, 200);
    block.performRender();
    frame();
    expect(block.visibleText()).toBe("0");

    block.prepareGeometry = () => block.setHitBox(6000, 100, 6100, 200);
    block.performRender();
    frame();
    expect(block.visibleText()).toBeUndefined();
  });

  it("keeps render delegation effective and resumes canvas paint after it is removed", () => {
    block.setRenderDelegated(true);
    frame();
    expect(block.visibleText()).toBeUndefined();
    expect(block.isVisible()).toBe(false);

    block.setRenderDelegated(false);
    frame();
    expect(block.visibleText()).toBe("0");
  });

  it("preserves a first-frame paint veto from onMount", () => {
    graph.setEntities({
      blocks: [{ id: "new", is: "suppressed", name: "new", x: 100, y: 100, width: 100, height: 100, anchors: [] }],
      connections: [],
    });
    frame();
    const view = graph.rootStore.blocksList.getBlockState("new")?.getViewComponent();
    if (!(view instanceof InitiallySuppressedBlock)) throw new Error("New block was not mounted");
    expect(view.visibleText()).toBeUndefined();
    view.allowPaint = true;
    view.performRender();
    frame();
    expect(view.visibleText()).toBe("0");
  });
});
