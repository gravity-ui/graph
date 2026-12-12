import { expect, test, type Page } from "@playwright/test";

import { GraphPageObject } from "../page-objects/GraphPageObject";

type Device = "mouse" | "touch" | "pen";

async function pointer(page: Page, device: Device) {
  const cdp = device !== "mouse" && (await page.context().newCDPSession(page));
  return async (action: "down" | "move" | "up", x: number) => {
    const y = 210;
    if (!cdp) {
      if (action !== "up") await page.mouse.move(x, y);
      if (action === "down") await page.mouse.down();
      if (action === "up") await page.mouse.up();
    } else if (device === "touch") {
      await cdp.send("Input.dispatchTouchEvent", {
        type: action === "down" ? "touchStart" : action === "move" ? "touchMove" : "touchEnd",
        touchPoints: [{ id: 1, x, y }],
      });
    } else {
      await cdp.send("Input.dispatchMouseEvent", {
        type: action === "down" ? "mousePressed" : action === "move" ? "mouseMoved" : "mouseReleased",
        x,
        y,
        pointerType: "pen",
        button: action === "move" ? "none" : "left",
        buttons: action === "up" ? 0 : 1,
        clickCount: 1,
      });
    }
  };
}

async function scene(page: Page, owner: "block" | "tool", changeAtStart = false, replace = false) {
  const fixture = new GraphPageObject(page);
  await fixture.initialize({
    blocks: [{ id: "a", is: "Block", name: "Card", x: 160, y: 160, width: 200, height: 110, anchors: [] }],
    settings: { canDrag: "all", input: { touchPolicy: "editor" } },
  });
  await fixture.evaluate((graph) => {
    graph.setConstants({ block: { SNAPPING_GRID_SIZE: 1 } });
    graph.cameraService.set({ x: 0, y: 0, scale: 1 });
  });
  await fixture.waitForFrames(2);
  return page.evaluateHandle(
    ({ owner, changeAtStart, replace }) => {
      const graph = window.graph;
      const root = graph.layers.$root!;
      const overlay = root.appendChild(document.createElement("div"));
      overlay.style.cssText = "position:absolute;left:160px;top:160px;z-index:100;pointer-events:auto";
      const card = overlay.appendChild(document.createElement("div"));
      overlay.appendChild(document.createElement("div"));
      const label = card.appendChild(document.createElement("span"));
      label.style.cssText = "display:block;width:200px;height:110px";
      label.textContent = "Card";
      const events: string[] = [];
      let id = 0;
      let lastX = 0;
      function change(): void {
        if (replace) card.replaceWith(card.cloneNode(true));
        else overlay.appendChild(card);
        events.push("change");
      }
      const start = () => {
        events.push(root.hasPointerCapture(id) ? "start" : "wrong surface");
        if (changeAtStart) change();
      };
      graph.on("press", ({ event, target }) => {
        id = event.pointerId;
        if (event.target !== label || target !== graph.blocks.getBlockState("a")?.getViewComponent())
          events.push("wrong hit");
      });
      graph.on("click", () => events.push("click"));
      graph.on("release", () => events.push("release"));
      graph.on("block-drag-start", start);
      let dragging = false;
      graph.dragService.$state.subscribe((state) => {
        if (dragging && !state.isDragging) events.push(state.cancelled ? "cancel" : "end");
        dragging = state.isDragging;
      });
      if (owner === "tool")
        graph.on("dragstart", (event) => {
          event.claim({
            owner: "Card",
            start,
            move: (_, [x]) => {
              lastX = x;
            },
            end: (_, [x]) => events.push(`end:${x}`),
            cancel: () => events.push("cancel"),
          });
        });
      return {
        pointerId: () => id,
        change,
        snapshot: () => ({
          events,
          lastX,
          x: graph.blocks.getBlockState("a")!.x,
          captured: root.hasPointerCapture(id),
          autoPan: graph.cameraService.getCameraState().autoPanningEnabled,
        }),
      };
    },
    { owner, changeAtStart, replace }
  );
}

for (const device of ["mouse", "touch", "pen"] as const) {
  test.describe(`scene capture with ${device}`, () => {
    test.use({ hasTouch: device === "touch" });
    for (const owner of ["tool", "block"] as const) {
      for (const change of ["replace", "reorder"] as const) {
        for (const when of ["start", "second move"] as const) {
          test(`${owner}: ${change} HTML on ${when}`, async ({ page, browserName }) => {
            test.skip(device !== "mouse" && browserName !== "chromium", "CDP input");
            const probe = await scene(page, owner, when === "start", change === "replace");
            const send = await pointer(page, device);
            await send("down", 210);
            await send("move", 240);
            await send("move", 270);
            if (when === "second move") await probe.evaluate(({ change }) => change());
            await send("move", 300);
            await send("up", 300);
            expect(await probe.evaluate(({ snapshot }) => snapshot())).toEqual({
              events: ["start", "change", "release", owner === "tool" ? "end:300" : "end"],
              x: owner === "tool" ? 160 : 250,
              lastX: owner === "tool" ? 300 : 0,
              captured: false,
              autoPan: false,
            });
          });
        }
      }
    }
  });
}

for (const failure of ["throws", "declined", "stolen"] as const) {
  test(`capture ${failure} leaves the next gesture usable`, async ({ page }) => {
    const probe = await scene(page, "tool");
    const send = await pointer(page, "mouse");
    if (failure !== "stolen") {
      await page.evaluate((failure) => {
        const root = window.graph.layers.$root!;
        const original = root.setPointerCapture;
        root.setPointerCapture = () => {
          root.setPointerCapture = original;
          if (failure === "throws") throw new DOMException("Unavailable", "NotFoundError");
        };
      }, failure);
    }
    await send("down", 210);
    await send("move", 240);
    await send("move", 260);
    if (failure === "stolen") {
      const id = await probe.evaluate(({ pointerId }) => pointerId());
      await page.evaluate((id) => {
        const root = window.graph.layers.$root!;
        if (!root.hasPointerCapture(id)) throw new Error("Missing scene capture");
        root.dispatchEvent(new PointerEvent("lostpointercapture", { pointerId: 99, bubbles: true }));
        document.body.setPointerCapture(id);
      }, id);
      await send("move", 280);
      expect(await page.evaluate((id) => document.body.hasPointerCapture(id), id)).toBe(true);
    }
    await send("up", 280);
    const events = failure === "stolen" ? ["start", "cancel"] : [];
    expect(await probe.evaluate(({ snapshot }) => snapshot())).toMatchObject({
      events,
      autoPan: false,
      captured: false,
      x: 160,
    });
    await send("down", 210);
    await send("move", 240);
    await send("up", 240);
    expect(await probe.evaluate(({ snapshot }) => snapshot())).toMatchObject({
      events: [...events, "start", "release", "end:240"],
      autoPan: false,
      captured: false,
    });
  });
}
