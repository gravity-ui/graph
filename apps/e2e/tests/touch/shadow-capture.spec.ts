import { expect, test, type CDPSession, type Page } from "@playwright/test";

import { GraphPageObject } from "../../page-objects/GraphPageObject";

// Firefox with touch emulation suppresses mouse input. Only the CDP cases need touch.
test.use({ hasTouch: async ({ browserName }, use) => use(browserName === "chromium") });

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

    for (const transferred of [false, true]) {
      for (const lift of [1, 2, "cancel"] as const) {
        test(`pan yields its capture to pinch (transferred: ${transferred}, lift: ${lift})`, async ({ page }) => {
          const probe = await page.evaluateHandle(() => {
            const graph = window.graph;
            const root = graph.layers.$root!;
            const overlay = root.appendChild(document.createElement("span"));
            overlay.style.cssText = "position:absolute;inset:0;pointer-events:auto;z-index:200";
            const events: string[] = [];
            let id = 0;
            graph.on("press", ({ event }) => {
              id ||= event.pointerId;
            });
            graph.on("pinch", ({ phase }) => events.push(phase));
            graph.on("release", () => events.push("release"));
            graph.on("click", () => events.push("click"));
            return {
              events,
              owns: () => root.hasPointerCapture(id),
              lose: () => root.releasePointerCapture(id),
            };
          });
          const cdp = await page.context().newCDPSession(page);
          await touch(cdp, "touchStart", 1, 100, 100);
          await touch(cdp, "touchMove", 1, 130, 100);
          if (transferred) await touch(cdp, "touchMove", 1, 160, 100);
          const x = transferred ? 160 : 130;
          await touch(cdp, "touchStart", 2, x + 100, 100);
          expect(await probe.evaluate(({ owns }) => owns())).toBe(true);
          await touch(cdp, "touchMove", 1, x + 20, 100);
          await expect.poll(() => probe.evaluate(({ events }) => events)).toEqual(["start", "update"]);
          const camera = await page.evaluate(() => window.graph.$camera.peek());
          expect(camera.scale).toBeCloseTo(0.8);
          expect(camera.x).toBeCloseTo(x + 20 - 80);
          if (lift === "cancel") {
            await probe.evaluate(({ lose }) => lose());
            await touch(cdp, "touchMove", 1, x + 40, 100);
            await touch(cdp, "touchEnd", 1, x + 40, 100);
            await touch(cdp, "touchEnd", 2, x + 100, 100);
            expect(await probe.evaluate(({ events }) => events)).toEqual(["start", "update", "cancel"]);
            expect(await page.evaluate(() => window.graph.$camera.peek().x)).toBeCloseTo(camera.x);
          } else {
            const remaining = x + (lift === 1 ? 100 : 20);
            await touch(cdp, "touchEnd", lift, x + (lift === 1 ? 20 : 100), 100);
            await touch(cdp, "touchMove", 3 - lift, remaining + 30, 100);
            await touch(cdp, "touchEnd", 3 - lift, remaining + 30, 100);
            expect(await probe.evaluate(({ events }) => events)).toEqual([
              "start",
              "update",
              "end",
              "release",
              "release",
            ]);
            expect(await page.evaluate(() => window.graph.$camera.peek().x)).toBeCloseTo(camera.x + 30);
          }
          expect(await probe.evaluate(({ owns }) => owns())).toBe(false);
          const before = await page.evaluate(() => window.graph.$camera.peek().x);
          await touch(cdp, "touchStart", 1, 100, 100);
          await touch(cdp, "touchMove", 1, 130, 100);
          await touch(cdp, "touchEnd", 1, 130, 100);
          expect(await page.evaluate(() => window.graph.$camera.peek().x)).toBeCloseTo(before + 30);
        });
      }
    }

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
