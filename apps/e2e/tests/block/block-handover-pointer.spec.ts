import { test, expect } from "@playwright/test";

import { ReactGraphPageObject } from "../../page-objects/ReactGraphPageObject";

/**
 * The handover to HTML under a still pointer (Task 8). block-1 (x 100..300, y 100..200) has an OUT anchor on its right
 * edge. The pointer rests on the anchor while the camera zooms across the detailed level; each zoom keeps the anchor
 * under the pointer. The graph's bus (`graph.on`) reports the pointer's target: at the detailed level the anchor is
 * hit through the block's HTML view (D4), at schematic through its scene look, at minimalistic not at all.
 */

const BLOCKS = [
  {
    id: "block-1",
    is: "Block" as const,
    x: 100,
    y: 100,
    width: 200,
    height: 100,
    name: "Block 1",
    anchors: [{ id: "out", blockId: "block-1", type: "OUT" }],
  },
];

/** Where the anchor rests on the canvas, in canvas pixels. */
const SCREEN = { x: 400, y: 300 };

type THandoverWindow = {
  /** Puts the anchor's point at SCREEN at this scale. */
  lookAt(scale: number): void;
  /** "anchor", "block" or "other". */
  nameOf(target: unknown): string;
  /** The bus's hover events since the last `takeLog()`. */
  takeLog(): string[];
  anchorPoint(): { x: number; y: number };
};

test.describe("The handover under a still pointer on an anchor", () => {
  let graphPO: ReactGraphPageObject;

  test.beforeEach(async ({ page }) => {
    graphPO = new ReactGraphPageObject(page);
    await graphPO.initialize({ blocks: BLOCKS, connections: [], settings: { useBlocksAnchors: true } });
    await page.evaluate(
      ({ screen }) => {
        const graph = window.graph;
        const view = () => graph.rootStore.blocksList.getBlockState("block-1")?.getViewComponent();
        const anchorPoint = (): { x: number; y: number } => {
          const block = view();
          const anchor = block?.connectedState.$anchors.value[0];
          if (!block || !anchor) throw new Error("no block-1 or its anchor");
          return block.getConnectionAnchorPosition(anchor);
        };
        const log: string[] = [];
        const nameOf = (target: unknown): string => {
          const state = graph.rootStore.blocksList.getBlockState("block-1");
          if (target !== undefined && target === state?.getAnchorById("out")?.getViewComponent()) return "anchor";
          return target !== undefined && target === state?.getViewComponent() ? "block" : "other";
        };
        graph.on("pointerenter", (event) => {
          log.push(`enter:${nameOf(event.target)}`);
        });
        graph.on("pointerleave", (event) => {
          log.push(`leave:${nameOf(event.target)}`);
        });
        const handover: THandoverWindow = {
          lookAt: (scale) => {
            const point = anchorPoint();
            graph.cameraService.set({ scale, x: screen.x - point.x * scale, y: screen.y - point.y * scale });
          },
          nameOf,
          takeLog: () => log.splice(0),
          anchorPoint,
        };
        (window as unknown as { handover: THandoverWindow }).handover = handover;
      },
      { screen: SCREEN }
    );
  });

  /** Moves the pointer onto the anchor at this scale and checks the bus made it the target. */
  async function restOnAnchor(scale: number): Promise<void> {
    await graphPO.page.evaluate((s) => (window as unknown as { handover: THandoverWindow }).handover.lookAt(s), scale);
    await graphPO.waitForFrames(5);
    const rect = await graphPO.page.evaluate(() => {
      const { left, top } = window.graph.getGraphCanvas().getBoundingClientRect();
      return { left, top };
    });
    await graphPO.page.mouse.move(rect.left + SCREEN.x - 20, rect.top + SCREEN.y - 20);
    await graphPO.page.mouse.move(rect.left + SCREEN.x, rect.top + SCREEN.y);
    await expect.poll(() => graphPO.page.evaluate(() => {
      const handover = (window as unknown as { handover: THandoverWindow }).handover;
      return handover.nameOf(window.graph.input.$hoveredComponent.value);
    })).toBe("anchor");
    const log = await graphPO.page.evaluate(() => (window as unknown as { handover: THandoverWindow }).handover.takeLog());
    expect(log).toContain("enter:anchor");
  }

  test("entering detailed keeps the anchor the target: no leave and enter while the HTML views mount", async () => {
    await restOnAnchor(0.5);
    await graphPO.page.evaluate(() => (window as unknown as { handover: THandoverWindow }).handover.lookAt(1));
    await graphPO.waitForFrames(10);
    expect(await graphPO.getRenderedHtmlBlockCount()).toBe(1);
    const after = await graphPO.page.evaluate(() => {
      const handover = (window as unknown as { handover: THandoverWindow }).handover;
      const view = window.graph.rootStore.blocksList.getBlockState("block-1")?.getViewComponent();
      return {
        held: view?.isHeldByHtml(),
        target: handover.nameOf(window.graph.input.$hoveredComponent.value),
        log: handover.takeLog(),
      };
    });
    expect(after).toEqual({ held: true, target: "anchor", log: [] });
  });

  for (const [level, scale, target, log] of [
    ["schematic", 0.5, "anchor", []],
    ["minimalistic", 0.1, "block", ["leave:anchor", "enter:block"]],
  ] as const) {
    test(`leaving detailed for ${level}: the frame that hides the HTML keeps no held hit`, async () => {
      await restOnAnchor(1);
      // The zoom and the graph frame after it, in one task: no other frame runs in between.
      const frame = await graphPO.page.evaluate((s) => {
        const graph = window.graph;
        const handover = (window as unknown as { handover: THandoverWindow }).handover;
        handover.lookAt(s);
        graph.scheduler.performUpdate();
        // React unmounts the view later; the frame's end hid its layer.
        const html = document.querySelector("[data-testid='block-block-1']");
        return {
          htmlHidden: html === null || html.closest(".layer-hidden") !== null,
          hit: handover.nameOf(graph.getElementOverPoint(handover.anchorPoint())),
          target: handover.nameOf(graph.input.$hoveredComponent.value),
        };
      }, scale);
      expect(frame).toEqual({ htmlHidden: true, hit: target, target });
      await graphPO.waitForFrames(10);
      expect(await graphPO.getRenderedHtmlBlockCount()).toBe(0);
      const later = await graphPO.page.evaluate(() => {
        const handover = (window as unknown as { handover: THandoverWindow }).handover;
        return {
          target: handover.nameOf(window.graph.input.$hoveredComponent.value),
          log: handover.takeLog(),
        };
      });
      expect(later).toEqual({ target, log: [...log] });
    });
  }
});

for (const renderer of ["canvas", "webgl"] as const) {
  test(`${renderer} and HTML keep the captured block until release over a new target`, async ({ page }) => {
    const fixture = new ReactGraphPageObject(page);
    await fixture.initialize({ blocks: BLOCKS, settings: { renderer } });
    await expect.poll(() => fixture.evaluate((graph) => graph.scene.$renderer.peek())).toBe(renderer);
    await fixture.evaluate((graph) => graph.cameraService.set({ x: 200, y: 150, scale: 1 }));
    await fixture.waitForFrames(6);
    await expect(page.getByTestId("block-block-1")).toBeVisible();
    const log = await page.evaluateHandle(() => {
      const graph = window.graph;
      const source = graph.blocks.getBlockState("block-1")!.getViewComponent();
      const events: string[] = [];
      graph.on("dragstart", ({ claim }) =>
        claim({
          owner: "Tool",
          start: () => events.push("start"),
          end: () => events.push("end"),
          cancel: () => events.push("cancel"),
        })
      );
      for (const type of ["pointerenter", "pointerleave"] as const) {
        graph.on(type, ({ target }) => {
          if (target === source) events.push(type);
        });
      }
      return { events, captured: () => graph.input.$hoveredComponent.peek() === source };
    });
    await page.mouse.move(350, 265);
    await expect.poll(() => log.evaluate(({ captured }) => captured())).toBe(true);
    await page.mouse.down();
    await page.mouse.move(370, 270);
    await page.mouse.move(390, 275);
    for (const scale of [0.5, 1, 0.5]) {
      await fixture.evaluate((graph, scale) => graph.cameraService.set({ x: 100, y: 100, scale }), scale);
      await fixture.waitForFrames(6);
      expect(await fixture.getRenderedHtmlBlockCount()).toBe(scale === 1 ? 1 : 0);
      expect(await log.evaluate(({ captured }) => captured())).toBe(true);
    }
    await fixture.evaluate((graph) => {
      graph.api.addBlock({ id: "cover", is: "Block", x: 480, y: 300, width: 200, height: 100, name: "Cover" });
      graph.cameraService.set({ x: 110, y: 100 });
    });
    await fixture.waitForFrames(5);
    expect(await log.evaluate(({ captured }) => captured())).toBe(true);
    await page.mouse.up();
    await expect
      .poll(() => fixture.evaluate((graph) => graph.input.$hoveredComponent.peek()?.getEntityId()))
      .toBe("cover");
    expect(await log.evaluate(({ events }) => events)).toEqual(["pointerenter", "start", "end", "pointerleave"]);
  });
}
