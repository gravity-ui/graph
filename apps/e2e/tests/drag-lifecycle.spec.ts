import { expect, test } from "@playwright/test";

import { GraphPageObject } from "../page-objects/GraphPageObject";

let graphPO: GraphPageObject;
let errors: string[];

test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  graphPO = new GraphPageObject(page);
  await graphPO.initialize({
    blocks: [
      { id: "a", is: "Block", name: "A", x: 300, y: 200, width: 200, height: 100 },
      { id: "b", is: "Block", name: "B", x: 600, y: 300, width: 200, height: 100 },
    ],
    connections: [],
    settings: { canDrag: "all", input: { dragThreshold: 0 } },
  });
});

async function expectReleased() {
  expect(await graphPO.evaluate((graph) => graph.cameraService.isAutoPanningEnabled())).toBe(false);
  expect(await graphPO.evaluate((graph) => graph.getGraphCanvas().style.userSelect)).not.toBe("none");
  expect(await graphPO.evaluate((graph) => graph.getCursorLayer().getMode())).toBe("auto");
}

const claimFailures = {
  start: ["start", "cancel"],
  "first move": ["start", "first move", "cancel"],
  "later move": ["start", "first move", "later move", "cancel"],
  "camera move": ["start", "first move", "camera move", "cancel"],
  cancel: ["start", "first move", "cancel"],
};

for (const [phase, cancelled] of Object.entries(claimFailures)) {
  test(`a claim failing on ${phase} releases capture before pointerup and the next gesture can drop`, async ({
    page,
  }) => {
    const probe = await page.evaluateHandle((failAt) => {
      const log: string[] = [];
      let pointerId: number;
      let failed = false;
      const record = (step: string) => {
        log.push(step);
        if (step === failAt && !failed) {
          failed = true;
          throw new Error("claim failed");
        }
      };
      window.graph.on("dragstart", ({ claim, pressEvent }) => {
        pointerId = pressEvent.pointerId;
        let moves = 0;
        claim({
          owner: "test tool",
          cursor: "crosshair",
          start: () => record("start"),
          move: (_event, _world, cause) =>
            record(cause === "scene" ? "camera move" : ++moves === 1 ? "first move" : "later move"),
          end: () => record("end"),
          cancel: () => record("cancel"),
        });
      });
      return {
        log,
        captured: () => Array.from(document.querySelectorAll("*")).some((el) => el.hasPointerCapture(pointerId)),
      };
    }, phase);
    const begin = async () => {
      await graphPO.block("a").hover();
      await page.mouse.down();
      await graphPO.hoverAt({ x: 430, y: 250 });
    };
    await begin();
    if (phase === "later move" || phase === "camera move" || phase === "cancel") {
      expect(await probe.evaluate((state) => state.captured())).toBe(true);
      expect(await graphPO.getCursor()).toBe("crosshair");
      if (phase === "camera move") {
        // Keep the pointer still. This error propagates to the camera caller.
        await expect(graphPO.evaluate((graph) => graph.cameraService.move(10, 0))).rejects.toThrow("claim failed");
      } else if (phase === "cancel") {
        await page.keyboard.press("Escape");
      } else {
        await graphPO.hoverAt({ x: 460, y: 250 });
      }
    }
    expect(await probe.evaluate((state) => state.captured())).toBe(false);
    expect(await probe.evaluate((state) => state.log)).toEqual(cancelled);
    await expectReleased();
    await graphPO.hoverAt({ x: 490, y: 250 });
    await page.mouse.up();
    await begin();
    await page.mouse.up();
    expect(await probe.evaluate((state) => state.log)).toEqual([...cancelled, "start", "first move", "end"]);
    expect(errors).toEqual(phase === "camera move" ? [] : ["claim failed"]);
    await probe.dispose();
  });
}

test("a later component failure cancels both selected blocks and publishes cancelled idle", async ({ page }) => {
  const calls = await page.evaluateHandle(() => {
    const graph = window.graph;
    graph.api.selectBlocks(["a", "b"], true);
    const log = { cancelled: [] as string[], moves: 0 };
    for (const id of ["a", "b"]) {
      const view = graph.blocks.getBlockState(id)?.getViewComponent();
      if (!view) throw new Error("Missing drag participant");
      const cancel = view.handleDragCancel.bind(view);
      view.handleDragCancel = (context) => {
        log.cancelled.push(id);
        cancel(context);
      };
      if (id === "b") {
        const drag = view.handleDrag.bind(view);
        view.handleDrag = (diff, context) => {
          if (++log.moves === 2) throw new Error("component failed");
          drag(diff, context);
        };
      }
    }
    return log;
  });
  const state = () =>
    graphPO.evaluate((graph) => {
      const { isDragging, cancelled, components } = graph.dragService.$state.peek();
      return { isDragging, cancelled, count: components.length };
    });
  await graphPO.block("a").hover();
  await page.mouse.down();
  await graphPO.hoverAt({ x: 430, y: 250 });
  expect(await state()).toMatchObject({ isDragging: true, count: 2 });
  await graphPO.hoverAt({ x: 460, y: 250 });
  expect(await state()).toEqual({ isDragging: false, cancelled: true, count: 0 });
  await expectReleased();
  const log = await calls.jsonValue();
  expect([...log.cancelled].sort()).toEqual(["a", "b"]);
  expect(log.moves).toBe(2);
  await graphPO.hoverAt({ x: 490, y: 250 });
  await page.mouse.up();
  expect(await calls.jsonValue()).toEqual(log);
  const x = (await graphPO.block("b").getGeometry()).x;
  await graphPO.block("a").dragTo({ x: 540, y: 250 }, { steps: 2 });
  expect((await graphPO.block("b").getGeometry()).x).toBeGreaterThan(x);
  expect(await state()).toEqual({ isDragging: false, cancelled: false, count: 0 });
  expect(errors).toEqual(["component failed"]);
  await calls.dispose();
});

for (const source of ["owner", "observer"] as const) {
  test(`startDrag without onCancel distinguishes a failing ${source}`, async ({ page }) => {
    const calls = await page.evaluateHandle((fault) => {
      const { EVENTS } = window.GraphModule;
      const surface = document.body.appendChild(document.createElement("button"));
      surface.style.cssText = "position:fixed;left:100px;top:100px";
      surface.textContent = "Drag";
      const log: string[] = [];
      surface.addEventListener("pointerdown", (initialEvent) => {
        const handle = window.graph.dragService.startDrag(
          {
            onUpdate: () => {
              log.push("update");
              if (fault === "owner" && log.length === 2) throw new Error("owner failed");
            },
            onEnd: () => log.push("end"),
          },
          { initialEvent, cursor: "crosshair", threshold: 0 }
        );
        handle.on(EVENTS.DRAG_CANCEL, () => log.push("cancel"));
        if (fault === "observer")
          handle.once(EVENTS.DRAG_UPDATE, () => {
            throw new Error("observer failed");
          });
      });
      return log;
    }, source);
    await page.getByRole("button", { name: "Drag" }).hover();
    await page.mouse.down();
    await page.mouse.move(180, 110);
    await page.mouse.move(210, 110);
    if (source === "owner") await expectReleased();
    await page.mouse.move(240, 110);
    await page.mouse.up();
    expect(await calls.jsonValue()).toEqual(
      source === "owner" ? ["update", "update", "cancel"] : ["update", "update", "update", "end"]
    );
    await expectReleased();
    expect(errors).toEqual([`${source} failed`]);
    await calls.dispose();
  });
}
