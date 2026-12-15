import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import type { Graph, TBlock } from "@gravity-ui/graph";

test.use({ viewport: { width: 960, height: 640 } });

async function pan(page: Page, preserveBlockDomOrder: boolean) {
  await page.goto("/react.html");
  await page.evaluate((preserveBlockDomOrder) => {
    const { Graph, GraphCanvas, GraphBlock, React, ReactDOM } = window.GraphModule;
    const blocks = Array.from({ length: 36 * 24 }, (_, i) => ({
      id: String(i),
      name: String(i),
      is: "Block",
      x: (i % 36) * 120 + 16,
      y: Math.floor(i / 36) * 80 + 10,
      width: 88,
      height: 60,
      anchors: [],
    }));
    const graph = new Graph({ blocks });
    window.graph = graph;
    // Give each card some layout work so the timing sample includes the cost of moving its subtree.
    const rows = Array.from({ length: 12 }, (_, key) =>
      React.createElement("div", { key }, React.createElement("span", null, "row"), React.createElement("b", null, key))
    );
    const renderBlock = (graph: Graph, block: TBlock) =>
      React.createElement(GraphBlock, {
        graph,
        block,
        children: React.createElement(
          "div",
          { style: { overflow: "hidden" } },
          React.createElement("input", { "data-id": block.id, defaultValue: block.name, size: 5 }),
          rows
        ),
      });
    const root = document.getElementById("root");
    if (!root) throw new Error("Missing graph root");
    ReactDOM.createRoot(root).render(React.createElement(GraphCanvas, { graph, renderBlock, preserveBlockDomOrder }));
    graph.start();
  }, preserveBlockDomOrder);
  await page.waitForFunction(() => window.graph.state === window.GraphModule.GraphState.READY);
  return page.evaluate(async () => {
    const graph = window.graph;
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const move = (step: number) => graph.cameraService.set({ x: -960 - step * 20, y: -640, scale: 1 });
    const mountedIds = () =>
      new Set(Array.from(document.querySelectorAll<HTMLInputElement>("input[data-id]"), (el) => el.dataset.id));
    const settle = async () => {
      const expected = new Set(
        graph.getComponentsInViewport([window.GraphModule.CanvasBlock]).map((b) => b.connectedState.id)
      );
      for (let attempt = 0; attempt < 120; attempt++) {
        await frame();
        const ids = mountedIds();
        if (expected.size > 0 && ids.size === expected.size && Array.from(ids).every((id) => id && expected.has(id))) {
          return expected;
        }
      }
      throw new Error(`Expected ${expected.size} viewport blocks, found ${mountedIds().size} mounted`);
    };

    // READY can precede registration of the initial hit boxes.
    await new Promise<void>((resolve) => graph.runAfterGraphReady(resolve));
    move(0);
    const before = await settle();
    // Row 10, column 15 stays on screen for the entire horizontal pan.
    const input = document.querySelector<HTMLInputElement>('input[data-id="375"]');
    const list = input?.closest(".graph-block-container")?.parentElement;
    if (!input || !list) throw new Error("Missing focused block");
    input.focus();
    input.setSelectionRange(1, 3);
    let blurs = 0;
    input.addEventListener("blur", () => blurs++);
    let added = 0;
    let removed = 0;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        added += record.addedNodes.length;
        removed += record.removedNodes.length;
      }
    });
    observer.observe(list, { childList: true });

    const intervals: number[] = [];
    await frame();
    let last = performance.now();
    for (let step = 1; step <= 36; step++) {
      move(step);
      await frame();
      const now = performance.now();
      intervals.push(now - last);
      last = now;
    }
    // Check the screen before giving React extra frames to fill the offscreen margin.
    const { x, y, width, height } = graph.cameraService.getRelativeViewportRect();
    const visible = graph.getElementsOverRect({ x: -x, y: -y, width, height }, [window.GraphModule.CanvasBlock]);
    const mounted = mountedIds();
    const missingVisibleIds = visible.map((block) => String(block.connectedState.id)).filter((id) => !mounted.has(id));
    const after = await settle();
    const settleMs = performance.now() - last;
    observer.disconnect();

    // A one-way pan shorter than one viewport crosses each entering or leaving column only once.
    const entered = Array.from(after).filter((id) => !before.has(id)).length;
    const left = Array.from(before).filter((id) => !after.has(id)).length;
    const mean = intervals.reduce((sum, t) => sum + t, 0) / intervals.length;
    intervals.sort((a, b) => a - b);
    return {
      entered,
      left,
      added,
      removed,
      visible: visible.length,
      missingVisibleIds,
      settleMs,
      blurs,
      focused: document.activeElement === input,
      selection: [input.selectionStart, input.selectionEnd],
      rafFps: 1000 / mean,
      meanMs: mean,
      p50Ms: intervals[Math.floor(intervals.length / 2)],
      p95Ms: intervals[Math.floor(intervals.length * 0.95)],
    };
  });
}

test("panning only inserts and removes blocks crossing the viewport margin", async ({ page }, testInfo) => {
  // Alternate the first run when repeating locally to reduce warm-up bias.
  const stableFirst = testInfo.repeatEachIndex % 2 === 1;
  const first = await pan(page, stableFirst);
  const second = await pan(page, !stableFirst);
  const [baseline, stable] = stableFirst ? [second, first] : [first, second];
  // Compare timings on the same machine. In CI only assert the DOM and focus invariants.
  const metrics = JSON.stringify({ stableFirst, baseline, stable }, null, 2);
  await testInfo.attach("block-pan.json", { body: metrics, contentType: "application/json" });
  expect(stable.entered).toBeGreaterThan(0);
  expect(stable.left).toBeGreaterThan(0);
  expect(stable.entered).toBe(baseline.entered);
  expect(stable.left).toBe(baseline.left);
  // The final screen covers eight rows and eight columns of the grid.
  expect(stable.visible).toBe(64);
  expect(stable.missingVisibleIds).toEqual([]);
  expect(stable.added).toBe(stable.entered);
  expect(stable.removed).toBe(stable.left);
  expect(stable.blurs).toBe(0);
  expect(stable.focused).toBe(true);
  expect(stable.selection).toEqual([1, 3]);
});
