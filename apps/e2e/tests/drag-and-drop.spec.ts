import { test, expect } from "@playwright/test";
import { GraphPageObject } from "../page-objects/GraphPageObject";

test.describe("Drag and Drop", () => {
  let graphPO: GraphPageObject;

  test.beforeEach(async ({ page }) => {
    graphPO = new GraphPageObject(page);

    // Initialize graph with test blocks positioned around center (where camera focuses)
    await graphPO.initialize({
      blocks: [
        {
          id: "block-1",
          is: "Block",
          x: 300,
          y: 200,
          width: 200,
          height: 100,
          name: "Block 1",
          anchors: [],
        },
        {
          id: "block-2",
          is: "Block",
          x: 600,
          y: 300,
          width: 200,
          height: 100,
          name: "Block 2",
          anchors: [],
        },
        {
          id: "block-3",
          is: "Block",
          x: 300,
          y: 500,
          width: 200,
          height: 100,
          name: "Block 3",
          anchors: [],
        },
      ],
      connections: [],
      settings: {
        canDrag: "all", // Enable drag for all blocks
        input: {
          dragThreshold: 0, // Disable threshold for precise drag testing
        },
      },
    });
  });

  test("a drag claim holds the captured target without repeating hover events", async () => {
    await graphPO.evaluate((graph) => {
      graph.on("dragstart", (event) => {
        const component = graph.blocks.getBlockState("block-2")?.getViewComponent();
        if (!component) throw new Error("Missing capture target");
        event.claim({ owner: "capture block", component, autopanning: false });
      });
    });
    const entered = await graphPO.events.listen("pointerenter");
    const from = await graphPO.block("block-1").getCenter();
    const to = await graphPO.block("block-3").getCenter();

    await graphPO.drag(from, to, { steps: 140 });

    const ids = await entered.analyze((events) => events.map((event) => event.target.props.id));
    expect(ids.filter((id) => id === "block-2")).toHaveLength(1);
    await graphPO.block("block-3").hover();
    await graphPO.waitForFrames(2);
    expect(await entered.analyze((events) => events.at(-1)?.target.props.id)).toBe("block-3");
  });

  test("a failed drag claim releases capture before pointerup and the next gesture can drop", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const probe = await page.evaluateHandle(() => {
      const log: string[] = [];
      let pointerId: number;
      window.graph.on("dragstart", ({ claim, pressEvent }) => {
        pointerId = pressEvent.pointerId;
        claim({
          owner: "test tool",
          cursor: "crosshair",
          move: () => {
            log.push("move");
            if (log.length === 2) throw new Error("move failed");
          },
          end: () => log.push("end"),
          cancel: () => log.push("cancel"),
        });
      });
      return {
        log,
        captured: () => Array.from(document.querySelectorAll("*")).some((el) => el.hasPointerCapture(pointerId)),
      };
    });
    const drag = async () => {
      await graphPO.block("block-1").hover();
      await page.mouse.down();
      await graphPO.hoverAt({ x: 430, y: 250 });
      expect(await probe.evaluate((state) => state.captured())).toBe(true);
      expect(await graphPO.getCursor()).toBe("crosshair");
      await graphPO.hoverAt({ x: 460, y: 250 });
    };
    await drag();
    expect(await probe.evaluate((state) => state.captured())).toBe(false);
    expect(await probe.evaluate((state) => state.log)).toEqual(["move", "move", "cancel"]);
    expect(await graphPO.evaluate((graph) => graph.cameraService.isAutoPanningEnabled())).toBe(false);
    expect(await graphPO.getCursor()).not.toBe("crosshair");
    await graphPO.hoverAt({ x: 490, y: 250 });
    await page.mouse.up();
    await drag();
    await page.mouse.up();
    expect(await probe.evaluate((state) => state.log)).toEqual(["move", "move", "cancel", "move", "move", "end"]);
    expect(errors).toEqual(["move failed"]);
    await probe.dispose();
  });

  test("Shift pressed at the end of a rectangle drag adds to the existing selection", async ({ page }) => {
    await graphPO.evaluate((graph) =>
      graph.setConstants({ selectionLayer: { SHIFT_STRATEGY: window.GraphModule.ESelectionStrategy.APPEND } })
    );
    await graphPO.block("block-3").click();
    await page.keyboard.down("Control");
    await graphPO.hoverAt({ x: 275, y: 175 });
    await page.mouse.down();
    await graphPO.hoverAt({ x: 525, y: 325 });
    await page.keyboard.down("Shift");
    await page.mouse.up();
    await page.keyboard.up("Shift");
    await page.keyboard.up("Control");
    expect((await graphPO.getSelectedBlockIds()).sort()).toEqual(["block-1", "block-3"]);
  });

  for (const cancel of [true, false]) {
    test(`a Shift transfer commits only on release (cancel: ${cancel})`, async ({ page }) => {
      const transfer = await page.evaluateHandle(() => {
        const calls: string[] = [];
        const graph = window.graph;
        const layer = graph.addLayer(window.GraphModule.BlockGroupsTransferLayer, {
          onTransferStart: () => calls.push("start"),
          onBlockGroupChange: (changes) => calls.push(...changes.map(({ targetGroup }) => String(targetGroup))),
          onTransferEnd: () => calls.push("end"),
        });
        layer.setGroups([{ id: "destination", rect: { x: 570, y: 275, width: 260, height: 150 } }]);
        return calls;
      });
      await graphPO.waitForFrames(2);
      await graphPO.block("block-1").hover();
      await page.mouse.down();
      await page.keyboard.down("Shift");
      await graphPO.hoverAt({ x: 700, y: 350 });
      expect(await transfer.jsonValue()).toEqual(["start"]);
      if (cancel) await page.keyboard.press("Escape");
      await page.mouse.up();
      await page.keyboard.up("Shift");
      expect(await transfer.jsonValue()).toEqual(cancel ? ["start"] : ["start", "destination", "end"]);
      await transfer.dispose();
    });
  }

  test("should drag block to new position", async () => {
    // Get block COM
    const block1 = graphPO.block("block-1");

    const initialGeometry = await block1.getGeometry();

    // Select block first
    await block1.click();

    // Drag block to new world position (also in visible area)
    const newWorldPos = { x: 700, y: 400 };
    await block1.dragTo(newWorldPos);

    const finalGeometry = await block1.getGeometry();

    // Position should have changed
    expect(finalGeometry.x).not.toBe(initialGeometry.x);
    expect(finalGeometry.y).not.toBe(initialGeometry.y);

    // Calculate center of final block
    const finalCenter = {
      x: finalGeometry.x + finalGeometry.width / 2,
      y: finalGeometry.y + finalGeometry.height / 2,
    };

    // Center should be close to target position (within 35 pixels tolerance)
    expect(Math.abs(finalCenter.x - newWorldPos.x)).toBeLessThan(35);
    expect(Math.abs(finalCenter.y - newWorldPos.y)).toBeLessThan(35);
  });

  test("should drag multiple selected blocks together", async ({ page }) => {
    // Get block COMs
    const block1 = graphPO.block("block-1");
    const block2 = graphPO.block("block-2");

    // Select two blocks
    await block1.click();

    await block2.click({ modifiers: ["ControlOrMeta"] });

    // Verify both are selected
    let selectedBlocks = await graphPO.getSelectedBlockIds();
    expect(selectedBlocks).toHaveLength(2);

    const initialGeometry1 = await block1.getGeometry();
    const initialGeometry2 = await block2.getGeometry();

    // Calculate initial relative distance
    const initialDeltaX = initialGeometry2.x - initialGeometry1.x;
    const initialDeltaY = initialGeometry2.y - initialGeometry1.y;

    // Drag first block to a different position (move both X and Y)
    // Block-1 center is at (400, 250), move to (500, 350)
    await block1.dragTo({ x: 500, y: 350 });

    const finalGeometry1 = await block1.getGeometry();
    const finalGeometry2 = await block2.getGeometry();

    // Both blocks should have moved
    expect(finalGeometry1.x).not.toBe(initialGeometry1.x);
    expect(finalGeometry1.y).not.toBe(initialGeometry1.y);
    expect(finalGeometry2.x).not.toBe(initialGeometry2.x);
    expect(finalGeometry2.y).not.toBe(initialGeometry2.y);

    // Relative distance should be preserved (within tolerance)
    const finalDeltaX = finalGeometry2.x - finalGeometry1.x;
    const finalDeltaY = finalGeometry2.y - finalGeometry1.y;

    expect(Math.abs(finalDeltaX - initialDeltaX)).toBeLessThan(5);
    expect(Math.abs(finalDeltaY - initialDeltaY)).toBeLessThan(5);
  });

  test("replacing another selected block during a drag keeps its new position", async ({ page }) => {
    await graphPO.evaluate((graph) => graph.api.selectBlocks(["block-1", "block-2"], true));
    const source = graphPO.block("block-1");
    await source.hover();
    await page.mouse.down();
    await graphPO.hoverAt({ x: 440, y: 260 });
    expect(await graphPO.evaluate((graph) => graph.dragService.$state.peek().components.length)).toBe(2);

    await graphPO.evaluate((graph) => {
      graph.blocks.deleteBlocks(["block-2"]);
      graph.api.addBlock({ id: "block-2", is: "Block", name: "Replacement", x: 520, y: 320, width: 150, height: 80 });
    });
    await graphPO.waitForFrames(3);
    await graphPO.hoverAt({ x: 470, y: 270 });
    await page.mouse.up();

    expect(await graphPO.block("block-2").getGeometry()).toMatchObject({ x: 520, y: 320 });
    expect(await graphPO.evaluate((graph) => graph.dragService.$state.peek().cancelled)).toBe(true);
  });

  test("should maintain block selection after drag", async () => {
    // Get block COM
    const block1 = graphPO.block("block-1");

    // Select a block
    await block1.click();

    // Verify it's selected
    let selectedBlocks = await graphPO.getSelectedBlockIds();
    expect(selectedBlocks).toContain("block-1");

    // Drag the block
    await block1.dragTo({ x: 300, y: 250 });

    // Block should still be selected after drag
    selectedBlocks = await graphPO.getSelectedBlockIds();
    expect(selectedBlocks).toContain("block-1");
  });

  test("should drag block with different zoom levels", async () => {
    // Get block and camera COMs
    const block1 = graphPO.block("block-1");
    const camera = graphPO.camera();

    // Select block first
    await block1.click();

    // Zoom in
    await camera.zoomToScale(0.8);

    const targetPos = { x: 350, y: 250 };

    // Drag block at this zoom level
    await block1.dragTo(targetPos);

    const finalGeometry = await block1.getGeometry();

    // Calculate center of final block
    const finalCenter = {
      x: finalGeometry.x + finalGeometry.width / 2,
      y: finalGeometry.y + finalGeometry.height / 2,
    };

    // Center should reach approximately target position (within 20 pixels tolerance)
    expect(Math.abs(finalCenter.x - targetPos.x)).toBeLessThan(20);
    expect(Math.abs(finalCenter.y - targetPos.y)).toBeLessThan(20);
  });
});
