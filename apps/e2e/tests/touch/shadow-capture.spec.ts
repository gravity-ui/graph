import { expect, test, type CDPSession, type Page } from "@playwright/test";

import { GraphPageObject } from "../../page-objects/GraphPageObject";

test.use({ hasTouch: true });

function touch(cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd", id: number, x: number, y: number) {
  return cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [{ id, x, y }] });
}

async function mountInShadow(page: Page, mode: ShadowRootMode) {
  const fixture = new GraphPageObject(page);
  await fixture.initialize({
    blocks: [{ id: "block", is: "Block", x: 200, y: 200, width: 200, height: 100, name: "Block", anchors: [] }],
    settings: { input: { touchPolicy: "editor" } },
  });
  await page.evaluate((mode) => {
    const root = document.querySelector("#root")!;
    const shadow = document.body.appendChild(document.createElement("div")).attachShadow({ mode });
    for (const style of document.head.querySelectorAll("style,link[rel=stylesheet]")) {
      shadow.append(style.cloneNode(true));
    }
    shadow.append(root);
    window.graph.cameraService.set({ x: 0, y: 0, scale: 1 });
    window.graph.api.selectBlocks(["block"], true);
  }, mode);
  await fixture.waitForFrames(2);
}

for (const mode of ["open", "closed"] as const) {
  test.describe(`graph in ${mode} Shadow DOM`, () => {
    test.beforeEach(async ({ page }) => mountInShadow(page, mode));

    test("a captured touch drags the selected block for the full gesture", async ({ page }) => {
      const events = await page.evaluateHandle(() => {
        const trace: string[] = [];
        const block = window.graph.blocks.getBlockState("block")!.getViewComponent()!;
        for (const type of ["press", "dragstart", "release", "click"] as const) {
          block.on(type, (event) => trace.push(event.type));
        }
        return trace;
      });
      const cdp = await page.context().newCDPSession(page);
      await touch(cdp, "touchStart", 1, 300, 250);
      await touch(cdp, "touchMove", 1, 330, 260);
      await touch(cdp, "touchMove", 1, 370, 280);
      await touch(cdp, "touchEnd", 1, 370, 280);

      expect(await page.evaluate(() => window.graph.blocks.getBlock("block"))).toMatchObject({ x: 270, y: 230 });
      expect(await events.jsonValue()).toEqual(["press", "dragstart", "release"]);
    });

    test("a native surface drag cancels when its mouse capture is released", async ({ page }) => {
      const probe = await page.evaluateHandle(() => {
        const graph = window.graph;
        const surface = graph.layers.$root!.appendChild(document.createElement("button"));
        surface.style.cssText = "position:absolute;left:50px;top:50px;width:100px;height:40px;z-index:100";
        const events: string[] = [];
        let id = 0;
        surface.addEventListener("pointerdown", (down) => {
          down.stopPropagation();
          id = down.pointerId;
          graph.dragService.startDrag(
            {
              onStart: () => events.push("start"),
              onCancel: () => events.push("cancel"),
              onEnd: () => events.push("end"),
            },
            { initialEvent: down, autopanning: false }
          );
        });
        return {
          events,
          loseCapture: () => {
            if (!surface.hasPointerCapture(id)) return false;
            surface.releasePointerCapture(id);
            return true;
          },
        };
      });
      await page.mouse.move(100, 70);
      await page.mouse.down();
      await page.mouse.move(125, 70);
      await page.mouse.move(150, 70);
      expect(await probe.evaluate(({ loseCapture }) => loseCapture())).toBe(true);
      await page.mouse.move(180, 70);
      await page.mouse.up();
      expect(await probe.evaluate(({ events }) => events)).toEqual(["start", "cancel"]);
    });

    test("a captured background pan joins a pinch and releases both contacts", async ({ page }) => {
      const events = await page.evaluateHandle(() => {
        const trace: string[] = [];
        window.graph.on("pinch", ({ phase }) => trace.push(phase));
        window.graph.on("release", () => trace.push("release"));
        return trace;
      });
      const cdp = await page.context().newCDPSession(page);
      await touch(cdp, "touchStart", 1, 100, 100);
      await touch(cdp, "touchMove", 1, 130, 100);
      expect(await page.evaluate(() => window.graph.$camera.peek().x)).toBe(30);
      await touch(cdp, "touchStart", 2, 230, 100);
      await touch(cdp, "touchMove", 1, 150, 100);
      await touch(cdp, "touchEnd", 1, 150, 100);
      await touch(cdp, "touchEnd", 2, 230, 100);

      expect(await events.jsonValue()).toEqual(["start", "update", "end", "release", "release"]);
      expect(await page.evaluate(() => window.graph.$camera.peek().scale)).toBeCloseTo(0.8);
    });
  });
}
