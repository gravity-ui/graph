import { Anchor, CanvasBlock } from "@gravity-ui/graph";
import type { Graph, GraphDragStartEvent, TBlock } from "@gravity-ui/graph";

export type Example = "drag" | "ports" | "navigation" | "activation";

export const examples = {
  drag: {
    number: "01",
    title: "Drag through HTML changes",
    steps: [
      "Drag the card by its title. Try a block drag, then a claimed drag.",
      "Keep moving after the title changes. Release once and check the position and owner.",
      "Try losing capture or removing the source. Expect one cancellation and no drop. Reset to restore a removed card.",
    ],
  },
  ports: {
    number: "02",
    title: "Connect or move",
    steps: [
      "Drag OUT to IN for one link. Drag the body to move it, or Shift-drag between bodies to connect.",
      "With protection on, Ctrl, Meta or Alt on OUT should leave the block and camera still. Shift alone can connect.",
      "Try a rejected source, a stopped event or competing tools. Turn protection off to allow the default drag when no tool claims it.",
    ],
  },
  navigation: {
    number: "03",
    title: "Pan, pinch and resume",
    steps: [
      "Pan on the grid with one finger. Add another, pinch, then lift either finger and keep moving. Repeat in reverse.",
      "Expect a smooth return to pan. A trackpad sends wheel events. In Page mode swipe to scroll the page.",
      "Drag the separate handle or type in the field. The camera should stay still.",
    ],
  },
  activation: {
    number: "04",
    title: "Activate or cancel",
    steps: [
      "Click the card to count an activation. Hold with a pen or finger for 500 ms to get one longpress instead.",
      "Press Escape while still down, then release. Repeat with Shift. Neither press should add a click.",
      "Drag at least 5 px, press Escape, then release. Expect one cancel. Drag again for one end.",
    ],
  },
};

export const defaults = {
  owner: "Block",
  change: "Replace title",
  timing: "During drag",
  tool: "Connect",
  protection: "On",
  policy: "Editor",
  camera: "Enabled",
  clicks: "Immediate",
};

export function interruptsCapture(change: string): boolean {
  return change === "Release capture" || change === "Transfer capture";
}

export type Settings = typeof defaults;
export type Report = (message: string, outcome?: boolean) => void;

class LargeAnchor extends Anchor {
  public static override SIZE = 44;
  public static override LOOK_EXTENT = 26;
  public static override DETAILED_HOVER_FACTOR = 1.08;
}

export class Card extends CanvasBlock {
  protected override getAnchorClass(): typeof LargeAnchor {
    return LargeAnchor;
  }
}

export function cards(example: Example, width: number, height: number): TBlock[] {
  const links = example === "ports";
  const stacked = links && width < 550;
  const w = links ? 156 : 212;
  const h = 104;
  const cx = Math.round(width / 2);
  const cy = Math.round((height - h) / 2);
  const left = cx - w / 2;
  const gap = Math.min(150, Math.round(width / 6));
  const card: TBlock = {
    id: "A",
    is: "Card",
    name: example === "activation" ? "Activate" : "Source",
    x: left,
    y: example === "navigation" ? 36 : cy,
    width: w,
    height: h,
    anchors: [],
  };
  if (!links) return [card];
  return [
    {
      ...card,
      x: stacked ? left - 40 : cx - gap - w,
      y: stacked ? cy - 80 : cy,
      anchors: [{ id: "out", blockId: "A", type: "OUT" }],
    },
    {
      ...card,
      id: "B",
      name: "Target",
      x: stacked ? left + 40 : cx + gap,
      y: stacked ? cy + 80 : cy,
      anchors: [{ id: "in", blockId: "B", type: "IN" }],
    },
  ];
}

// The tool moves the same model the block drag would move. Only the winning tool writes geometry.
export function claimCard(graph: Graph, event: GraphDragStartEvent, start: () => void, report: Report): void {
  const card = graph.blocks.getBlockState("A");
  if (!card || event.target !== card.getViewComponent()) return;
  const { x, y } = card;
  const origin = event.start.world;
  const move = ([px, py]: [number, number]) =>
    graph.api.updateBlock({ id: "A", x: x + px - origin.x, y: y + py - origin.y });
  event.claim({
    owner: "Card",
    cursor: "grabbing",
    start,
    move: (_, point) => move(point),
    end: (_, point) => {
      move(point);
      report("Card tool · end", true);
    },
    cancel: () => report("Card tool · cancel", true),
  });
}

export function claimPan(graph: Graph, event: GraphDragStartEvent, report: Report): void {
  let previous = event.pressEvent;
  event.claim({
    owner: "Pan",
    cursor: "grabbing",
    autopanning: false,
    start: () => report("Pan tool · start"),
    move: (sample) => {
      graph.cameraService.move(sample.clientX - previous.clientX, sample.clientY - previous.clientY);
      previous = sample;
    },
    end: () => report("Pan tool · end", true),
    cancel: () => report("Pan tool · cancel", true),
  });
}
