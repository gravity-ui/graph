import { Block } from "../../../components/canvas/blocks/Block";
import type { TBlock } from "../../../components/canvas/blocks/Block";
import { frames } from "../../../components/canvas/scene/test/utils/sceneTestKit";
import { Graph } from "../../../graph";
import { Component } from "../../../lib/scene/Component";
import type { ComponentProps } from "../../../lib/scene/Component";
import type { ChildDescriptor } from "../../../lib/scene/descriptors";
import type { TScenePrimitive } from "../../../lib/scene/types";
import { ECanDrag } from "../../../store/settings";
import type { TGraphSettingsPatch } from "../../../store/settings";
import { pointer } from "../../../test/pointer";

type TButtonProps = ComponentProps & { id: string; width: number };

/** The run buttons of the mounted blocks, by block id. */
const buttons = new Map<string, RunButton>();

/** A block's run button: a 40 x 30 rect 8 units in from its top right, on the schematic level. It is not draggable. */
class RunButton extends Component<TButtonProps> {
  public static override entityType = "runButton";

  public override getEntityId(): string {
    return this.props.id;
  }

  protected override minimalistic(): readonly TScenePrimitive[] {
    return [];
  }

  protected override schematic(): readonly TScenePrimitive[] {
    return [{ kind: "rect", part: "button", x: this.props.width - 48, y: 8, width: 40, height: 30 }];
  }
}

class ButtonBlock extends Block {
  protected override updateChildren(): ChildDescriptor[] {
    const id = String(this.props.id);
    const ref = (component: RunButton): void => {
      buttons.set(id, component);
    };
    return [RunButton.create({ id, width: this.model.width }, { key: "run", ref }), ...(super.updateChildren() ?? [])];
  }
}

const blockAt = (id: string, x: number): TBlock => ({
  id,
  is: "ButtonBlock",
  name: id,
  x,
  y: 100,
  width: 200,
  height: 100,
  anchors: [],
});

type TClientPoint = readonly [number, number];

// Scale 0.5, the camera at the origin: client = world / 2. Block a spans client x 50..150, block b x 200..300.
/** World (272, 122): block a's button (world x 252..292, y 108..138). */
const BUTTON_A: TClientPoint = [136, 61];
/** The pointer's move while the button is held, in client px: 80 x 40 world units at scale 0.5. */
const MOVE: TClientPoint = [40, 20];

describe("a press on a child that is not draggable", () => {
  let graph: Graph;
  let root: HTMLDivElement;
  /** The press events that reached block a's button and block a, as `component:type`. */
  let log: string[];

  const blockView = (id: string): Block | undefined => graph.rootStore.blocksList.getBlockState(id)?.getViewComponent();

  const nameOf = (component: unknown): string => {
    if (component === blockView("a")) return "a";
    if (component === blockView("b")) return "b";
    if (component === buttons.get("a")) return "button a";
    return "other";
  };

  function mount(settings: TGraphSettingsPatch): void {
    log = [];
    buttons.clear();
    root = document.createElement("div");
    Object.defineProperties(root, { clientWidth: { value: 1000 }, clientHeight: { value: 800 } });
    document.body.append(root);
    graph = new Graph(
      {
        settings: { blockComponents: { ButtonBlock }, input: { dragThreshold: 0 }, ...settings },
      },
      root
    );
    graph.start();
    graph.cameraService.set({ scale: 0.5, x: 0, y: 0 });
    graph.setEntities({ blocks: [blockAt("a", 100), blockAt("b", 400)], connections: [] });
    frames(4);
    const button = buttons.get("a");
    const block = blockView("a");
    if (!button || !block) throw new Error("block a or its button did not mount");
    button.on("press", () => log.push("button:press"));
    block.on("press", () => log.push("block:press"));
    graph.on("press", () => log.push("graph:press"));
  }

  function sample(type: string, point: TClientPoint, button = 0, pointerType = "mouse"): void {
    const held = button === 1 ? 4 : 1;
    pointer(type === "pointerdown" ? root : document, type, {
      clientX: point[0],
      clientY: point[1],
      button,
      buttons: type === "pointerup" ? 0 : held,
      pointerType,
    });
  }

  function pressAndDrag(point: TClientPoint, button = 0, pointerType = "mouse"): string[] {
    const to: TClientPoint = [point[0] + MOVE[0], point[1] + MOVE[1]];
    sample("pointerdown", point, button, pointerType);
    sample("pointermove", to, button, pointerType);
    const dragged = graph.dragService.$state.value.components.map(nameOf);
    sample("pointerup", to, button, pointerType);
    return dragged;
  }

  const positionOf = (id: string): [number, number] => {
    const state = graph.rootStore.blocksList.getBlockState(id);
    return [state?.x ?? NaN, state?.y ?? NaN];
  };

  const cameraPosition = (): [number, number] => {
    const { x, y } = graph.cameraService.getCameraState();
    return [x, y];
  };

  afterEach(() => {
    graph.unmount();
    root.remove();
    jest.restoreAllMocks();
  });

  describe("DragService", () => {
    // The camera's drag is off: DragService alone decides about the press.

    it("delivers press to child and block, then drags only that block in ALL", () => {
      mount({ canDrag: ECanDrag.ALL, camera: { navigation: false } });
      expect(pressAndDrag(BUTTON_A)).toEqual(["a"]);
      expect(positionOf("a")).toEqual([180, 140]);
      expect(positionOf("b")).toEqual([400, 100]);
      expect(log).toEqual(["button:press", "block:press", "graph:press"]);
    });

    it("drags the selection for a press on a child of a selected block in ONLY_SELECTED", () => {
      mount({ canDrag: ECanDrag.ONLY_SELECTED, camera: { navigation: false } });
      graph.api.selectBlocks(["a", "b"], true);
      frames(2);
      expect(pressAndDrag(BUTTON_A)).toEqual(["a", "b"]);
      expect(positionOf("a")).toEqual([180, 140]);
      expect(positionOf("b")).toEqual([480, 140]);
      expect(log).toEqual(["button:press", "block:press", "graph:press"]);
    });

    it.each([
      ["a", "pointermove"],
      ["b", "scene"],
      ["b", "pointerup"],
    ])("cancels a selection drag when block %s is replaced before %s", (id, next) => {
      mount({ canDrag: ECanDrag.ALL });
      graph.api.selectBlocks(["a", "b"], true);
      frames();
      const original = blockView(id);
      const other = blockView(id === "a" ? "b" : "a");
      if (!original || !other) throw new Error("Missing selected block");
      const cancelled = jest.spyOn(other, "handleDragCancel");
      const staleDrop = jest.spyOn(original, "handleDragEnd");
      sample("pointerdown", BUTTON_A);
      sample("pointermove", [155, 70]);
      expect(graph.dragService.$state.peek().components).toEqual([blockView("a"), blockView("b")]);
      graph.blocks.deleteBlocks([id]);
      graph.api.addBlock(blockAt(id, 700));
      frames();
      const replacement = blockView(id);
      expect(replacement?.isMounted()).toBe(true);
      expect(replacement === original).toBe(false);
      expect(original.isMounted()).toBe(false);

      if (next === "scene") graph.cameraService.move(20, 0);
      else sample(next, [185, 75]);
      expect(graph.dragService.$state.peek()).toMatchObject({ isDragging: false, cancelled: true });
      sample("pointerup", [185, 75]);
      expect(positionOf(id)).toEqual([700, 100]);
      expect(cancelled).toHaveBeenCalledTimes(1);
      expect(staleDrop).not.toHaveBeenCalled();
      expect(graph.cameraService.isAutoPanningEnabled()).toBe(false);
    });

    it("skips a participant replaced synchronously by the preceding participant's drop listener", () => {
      mount({ canDrag: ECanDrag.ALL });
      graph.api.selectBlocks(["a", "b"], true);
      frames();
      const dropped: string[] = [];
      graph.on("block-drag-end", ({ block }) => {
        dropped.push(String(block.id));
        if (block.id === "a") {
          graph.blocks.deleteBlocks(["b"]);
          graph.api.addBlock(blockAt("b", 700));
          frames();
        }
      });
      pressAndDrag(BUTTON_A);
      expect(dropped).toEqual(["a"]);
      expect(positionOf("b")).toEqual([700, 100]);
    });

    it.each(["block-drag", "block-drag-start"] as const)("honors synchronous cancel from %s", (event) => {
      mount({ canDrag: ECanDrag.ALL });
      graph.on(event, () => graph.dragService.cancel(), { once: true });
      pressAndDrag(BUTTON_A);
      expect(graph.dragService.$state.peek()).toMatchObject({ isDragging: false, cancelled: true });
      expect(positionOf("a")).toEqual([100, 100]);

      // A vetoed subsequent start must never reuse coordinates from the cancelled start.
      graph.on("block-drag-start", (start) => start.preventDefault(), { once: true });
      pressAndDrag(BUTTON_A);
      expect(positionOf("a")).toEqual([100, 100]);
    });

    it("finishes the original participants when an observer changes the published list", () => {
      mount({ canDrag: ECanDrag.ALL });
      graph.api.selectBlocks(["a", "b"], true);
      frames();
      const ended: string[] = [];
      graph.on("block-drag-end", ({ block }) => ended.push(String(block.id)));
      sample("pointerdown", BUTTON_A);
      sample("pointermove", [155, 70]);
      const state = graph.dragService.$state;
      state.peek().components.length = 0;
      state.value = { ...state.peek(), components: [] };
      sample("pointermove", [176, 81]);
      sample("pointerup", [176, 81]);
      expect(positionOf("b")).toEqual([480, 140]);
      expect(ended).toEqual(["a", "b"]);
    });

    it("does not apply a block-drag default to a replacement made by the listener", () => {
      mount({ canDrag: ECanDrag.ALL });
      graph.on(
        "block-drag",
        () => {
          graph.blocks.deleteBlocks(["a"]);
          graph.api.addBlock(blockAt("a", 700));
          frames();
        },
        { once: true }
      );
      pressAndDrag(BUTTON_A);
      expect(positionOf("a")).toEqual([700, 100]);
    });

    it("starts the replacement with fresh drag coordinates when its next drag start is vetoed", () => {
      mount({ canDrag: ECanDrag.ALL });
      sample("pointerdown", BUTTON_A);
      sample("pointermove", [155, 70]);
      graph.blocks.deleteBlocks(["a"]);
      graph.api.addBlock(blockAt("a", 700));
      frames();
      sample("pointerup", [155, 70]);

      const veto = jest.fn((event: { preventDefault(): void }) => event.preventDefault());
      graph.on("block-drag-start", veto);
      pressAndDrag([400, 75]);
      expect(veto).toHaveBeenCalledTimes(1);
      expect(positionOf("a")).toEqual([700, 100]);
    });

    it.each(["pointermove", "scene"])(
      "cancels a claimed drag before %s when its pressed child's block is replaced",
      (next) => {
        mount({ canDrag: ECanDrag.ALL });
        const owner = { owner: "tool", component: blockView("b"), move: jest.fn(), cancel: jest.fn(), end: jest.fn() };
        graph.on("dragstart", ({ claim }) => claim(owner));
        sample("pointerdown", BUTTON_A);
        sample("pointermove", [155, 70]);
        expect(owner.move).toHaveBeenCalledTimes(1);
        owner.move.mockClear();
        graph.blocks.deleteBlocks(["a"]);
        graph.api.addBlock(blockAt("a", 700));
        frames();

        if (next === "scene") graph.cameraService.move(20, 0);
        else sample("pointermove", [185, 75]);
        expect(owner.cancel).toHaveBeenCalledTimes(1);
        sample("pointerup", [185, 75]);
        expect(owner.move).not.toHaveBeenCalled();
        expect(owner.end).not.toHaveBeenCalled();
        expect(graph.cameraService.isAutoPanningEnabled()).toBe(false);
      }
    );

    it("drags nothing for a press on a child of an unselected block in ONLY_SELECTED, and stops nothing", () => {
      // Characterization: the same as a press on the body of an unselected block.
      mount({ canDrag: ECanDrag.ONLY_SELECTED, camera: { navigation: false } });
      graph.api.selectBlocks(["b"], true);
      frames(2);
      expect(pressAndDrag(BUTTON_A)).toEqual([]);
      expect(positionOf("a")).toEqual([100, 100]);
      expect(positionOf("b")).toEqual([400, 100]);
      expect(log).toEqual(["button:press", "block:press", "graph:press"]);
    });

    it("treats a child of an unavailable owner as background before dispatching press", () => {
      mount({ canDrag: ECanDrag.ALL, camera: { navigation: false } });
      const block = blockView("a");
      if (!block) throw new Error("block a did not mount");
      jest.spyOn(block, "isEntityAvailable").mockReturnValue(false);
      expect(pressAndDrag(BUTTON_A)).toEqual([]);
      expect(positionOf("a")).toEqual([100, 100]);
      expect(log).toEqual(["graph:press"]);
    });

    it("drags the selected blocks through their child with a pen override", () => {
      mount({ canDrag: { default: ECanDrag.NONE, pen: ECanDrag.ONLY_SELECTED } });
      graph.api.selectBlocks(["a", "b"], true);
      frames(2);
      expect(pressAndDrag(BUTTON_A, 0, "pen")).toEqual(["a", "b"]);
      expect(cameraPosition()).toEqual([0, 0]);
      expect(positionOf("b")).toEqual([480, 140]);
    });
  });

  describe("Camera", () => {
    function mountCamera(settings: TGraphSettingsPatch): void {
      mount({ camera: { navigation: true }, ...settings });
    }

    it("does not pan for a press on a child of a draggable block", () => {
      mountCamera({ canDrag: ECanDrag.ALL });
      pressAndDrag(BUTTON_A);
      expect(cameraPosition()).toEqual([0, 0]);
    });

    it("keeps a touch on an unselected child with the camera if selection changes before the threshold", () => {
      mountCamera({ canDrag: { default: ECanDrag.ALL, touch: ECanDrag.ONLY_SELECTED } });
      graph.on("press", () => graph.api.selectBlocks(["a"], true));
      expect(pressAndDrag(BUTTON_A, 0, "touch")).toEqual([]);
      expect(cameraPosition()).toEqual(MOVE);
      expect(positionOf("a")).toEqual([100, 100]);
    });

    it.each([
      ["NONE, where no block is draggable", ECanDrag.NONE],
      ["ONLY_SELECTED, with the block unselected", ECanDrag.ONLY_SELECTED],
    ])("pans for a press on a child whose chain has nothing draggable: %s", (_name: string, canDrag: ECanDrag) => {
      // Characterization: the same as a press on the body of a block that is not draggable.
      mountCamera({ canDrag });
      pressAndDrag(BUTTON_A);
      expect(cameraPosition()).toEqual(MOVE);
    });

    it("pans for a middle-button press on a child of a draggable block", () => {
      // Characterization: the middle button pans whatever is under the pointer.
      mountCamera({ canDrag: ECanDrag.ALL });
      pressAndDrag(BUTTON_A, 1);
      expect(cameraPosition()).toEqual(MOVE);
    });
  });
});
