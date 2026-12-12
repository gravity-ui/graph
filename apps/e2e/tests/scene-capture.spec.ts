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

test("nested and sibling scenes own their inputs and leave native controls alone", async ({ page }) => {
  const fixture = new GraphPageObject(page);
  await fixture.initialize({ blocks: [] });
  const probe = await page.evaluateHandle(() => {
    const parent = window.graph;
    const root = parent.layers.$root!;
    const log: string[] = [];
    function mount(host: HTMLElement, x: number) {
      const el = host.appendChild(document.createElement("div"));
      el.style.cssText = `position:absolute;left:${x}px;top:100px;width:230px;height:240px;z-index:200;pointer-events:auto`;
      const scene = new window.GraphModule.Graph({}, el);
      scene.start();
      return scene;
    }
    const nested = mount(root, 100);
    const sibling = mount(document.body, 430);
    const button = root.appendChild(document.createElement("button"));
    button.style.cssText = "position:absolute;top:10px;left:40px;width:120px;height:50px;z-index:300";
    button.textContent = "Activate";
    button.onclick = () => log.push("native");
    const field = root.appendChild(document.createElement("input"));
    field.style.cssText = "position:absolute;top:10px;left:180px;width:120px;height:50px;z-index:300";
    for (const [name, graph] of Object.entries({ parent, nested, sibling })) {
      graph.on("press", () => log.push(name));
      graph.on("click", () => log.push("click"));
      graph.on("dragstart", ({ claim }) => claim({ owner: name, end: () => log.push(name + " end") }));
    }
    return log;
  });
  await page.getByRole("button", { name: "Activate" }).click();
  await page.getByRole("textbox").click();
  await page.keyboard.type("Words");
  await expect(page.getByRole("textbox")).toHaveValue("Words");
  for (const x of [180, 520, 760]) {
    await page.mouse.move(x, 200);
    await page.mouse.down();
    await page.mouse.move(x + 50, 200);
    await page.mouse.move(380, 200);
    await page.mouse.up();
  }
  expect(await probe.jsonValue()).toEqual([
    "native",
    "nested",
    "nested end",
    "sibling",
    "sibling end",
    "parent",
    "parent end",
  ]);
});

test("Escape before and after the threshold leaves the next activation usable", async ({ page }) => {
  const probe = await scene(page, "tool");
  const send = await pointer(page, "mouse");
  for (const shift of [false, true]) {
    if (shift) await page.keyboard.down("Shift");
    await send("down", 210);
    await page.keyboard.press("Escape");
    await send("up", 210);
    if (shift) await page.keyboard.up("Shift");
  }
  await send("down", 210);
  await send("move", 240);
  await page.keyboard.press("Escape");
  await send("up", 240);
  await page.mouse.click(210, 210);
  expect(await probe.evaluate(({ snapshot }) => snapshot().events)).toEqual(["start", "cancel", "release", "click"]);
});

test.describe("touch before the threshold", () => {
  test.use({ hasTouch: true });
  test("losing implicit capture aborts the press and does not acquire the scene", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "CDP input");
    const probe = await scene(page, "tool");
    const send = await pointer(page, "touch");
    await page.evaluate(() => window.graph.updateSettings({ input: { dragThreshold: 60 } }));
    await send("down", 210);
    // Allow the browser to apply pending implicit capture without starting a drag.
    await send("move", 235);
    const id = await probe.evaluate(({ pointerId }) => pointerId());
    await page.evaluate((id) => {
      const root = window.graph.layers.$root!;
      const child = root.querySelector("span");
      if (root.hasPointerCapture(id) || !child?.hasPointerCapture(id)) throw new Error("Missing implicit capture");
      child.releasePointerCapture(id);
    }, id);
    await send("move", 290);
    await send("up", 290);
    expect(await probe.evaluate(({ snapshot }) => snapshot().events)).toEqual([]);
    await send("down", 210);
    await send("move", 300);
    await send("up", 300);
    expect(await probe.evaluate(({ snapshot }) => snapshot().events)).toEqual(["start", "release", "end:300"]);
  });
});
