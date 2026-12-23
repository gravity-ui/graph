import type { TPoint, TSceneRenderer } from "@gravity-ui/graph";
import { GraphPO } from "@gravity-ui/graph-playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { build } from "esbuild";

// Run the actual consumer from Storybook, including its React hooks, against the built workspace packages.
// The repository's generic fixture exports only a subset of graph-react. No second Graph/React copy in this page.
let editor: { js: string; css: string };
test.describe.configure({ mode: "default" });
test.use({ hasTouch: true, deviceScaleFactor: 2 });
test.beforeAll(async () => {
  const { outputFiles } = await build({
    stdin: {
      resolveDir: __dirname,
      contents: `
        import {createElement} from "react";
        import {createRoot} from "react-dom/client";
        import "@gravity-ui/graph/styles.css";
        import "@gravity-ui/graph-react/styles.css";
        import {OperationEditor} from "../../storybook/src/stories/canvas/sceneInteraction/OperationEditor";
        const root = document.querySelector("main");
        createRoot(root).render(createElement(OperationEditor, {renderer: root.dataset.renderer, html: true}));
      `,
    },
    bundle: true,
    outfile: "editor.js",
    write: false,
    jsx: "automatic",
    target: "es2020",
  });
  const js = outputFiles.find((file) => file.path.endsWith(".js"));
  const css = outputFiles.find((file) => file.path.endsWith(".css"));
  if (!js || !css) throw new Error("Missing editor bundle");
  editor = { js: js.text, css: css.text };
});

async function openEditor(page: Page, renderer: TSceneRenderer) {
  await page.setContent(`<!doctype html><body style="margin:0"><main data-renderer="${renderer}"></main></body>`);
  await page.addStyleTag({ content: editor.css });
  await page.addScriptTag({ content: editor.js });
  const po = new GraphPO(page.locator("main"));
  await po.waitForReady();
  await expect.poll(() => po.evaluate((g) => [g.scene.$renderer.value, g.scene.state])).toEqual([renderer, "ready"]);
  await expect(page.getByRole("button", { name: "Выход Б" })).toBeVisible();
  return po;
}

function screenPoint(po: GraphPO, point: TPoint) {
  return po.evaluate((g, world) => {
    const [x, y] = g.cameraService.getAbsoluteXY(world.x, world.y);
    const rect = g.getGraphCanvas().getBoundingClientRect();
    return { x: x + rect.left, y: y + rect.top };
  }, point);
}

function portPoint(po: GraphPO, block: string, id: string) {
  return po.evaluate(
    (g, { block, id }) => {
      const card = g.blocks.getBlockState(block)?.getViewComponent();
      const anchor = card?.getAnchor(id);
      if (!card || !anchor || anchor.getParent() !== card || card.requireAnchorPort(id).owner !== anchor)
        throw new Error("Missing live anchor or wrong port owner");
      const point = anchor.getPosition();
      if (g.getElementOverPoint(point) !== anchor) throw new Error("The displayed port is not the topmost target");
      return point;
    },
    { block, id }
  );
}

async function displayedPort(page: Page, po: GraphPO, block: string, id: string) {
  const expected = await screenPoint(po, await portPoint(po, block, id));
  const dot = page.locator(`[data-port="${block}-${id}"]`);
  await expect(dot).toBeInViewport();
  await expect
    .poll(async () => {
      const box = await dot.boundingBox();
      if (!box) return Infinity;
      return Math.hypot(box.x + box.width / 2 - expected.x, box.y + box.height / 2 - expected.y);
    })
    .toBeLessThan(1.5);
  return expected;
}

const notePoint = { x: 360, y: 340 };
const paper = [255, 238, 181, 255];

function exportPixel(po: GraphPO, point: TPoint) {
  return po.evaluate((g, world) => {
    const [x, y] = g.cameraService.getAbsoluteXY(world.x, world.y);
    const ctx = g.scene.toImage({ pixelRatio: 1 }).getContext("2d");
    if (!ctx) throw new Error("Missing export context");
    return Array.from(ctx.getImageData(x, y, 1, 1).data);
  }, point);
}

for (const renderer of ["canvas", "webgl"] as const) {
  test(`${renderer}: first touch connects the two free ports through the HTML view`, async ({ page }) => {
    const po = await openEditor(page, renderer);
    const initial = await po.block("read").getGeometry();
    expect(await po.getConnections()).toHaveLength(1);
    const from = await displayedPort(page, po, "read", "extra");
    const to = await displayedPort(page, po, "write", "extra");
    const events = await page.evaluateHandle(() => {
      const samples: string[] = [];
      for (const type of ["pointerdown", "pointermove", "pointerup"] as const)
        document.addEventListener(type, (e) => samples.push(`${e.type}:${e.pointerType}:${e.isTrusted}`), true);
      return samples;
    });
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x + 30, y: from.y }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [to] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    const samples = await events.jsonValue();
    await events.dispose();
    expect(samples[0]).toBe("pointerdown:touch:true");
    expect(samples).toContain("pointerup:touch:true");
    await expect.poll(() => po.getConnections()).toHaveLength(2);
    expect(await po.hasConnectionBetween("read", "write", { sourceAnchorId: "extra", targetAnchorId: "extra" })).toBe(
      true
    );
    await po.drag(await portPoint(po, "read", "extra"), await portPoint(po, "write", "main"));
    expect(await po.getConnections()).toHaveLength(2);
    expect(await po.hasConnectionBetween("read", "write", { sourceAnchorId: "extra", targetAnchorId: "main" })).toBe(
      false
    );
    expect(await po.block("read").getGeometry()).toEqual(initial);
  });

  test(`${renderer}: label, scene dot and button keep their owner through reorder, resize and HTML handover`, async ({
    page,
  }) => {
    const po = await openEditor(page, renderer);
    const label = page.getByRole("button", { name: "Выход Б" });
    const run = page.getByRole("button", { name: "Запустить Чтение" });
    await label.click();
    await expect(label).toHaveText("Б · 1");
    await expect(label).toHaveAttribute("aria-pressed", "true");
    await run.click();
    await expect(run).toHaveText("Пуск · 1");
    expect(await po.getSelectedBlockIds()).toEqual([]);
    const before = await portPoint(po, "read", "extra");
    const update = await po.evaluate(async (g) => {
      const model = g.blocks.getBlockState("read");
      const block = model?.getViewComponent();
      const anchor = block?.getAnchor("extra");
      const port = block?.requireAnchorPort("extra");
      if (!model || !block || !anchor || !port) throw new Error("Missing extra port");
      const anchors = [...model.$anchors.value].reverse().map((a, index) => ({ ...a, index }));
      g.api.updateBlock({ id: "read", anchors, width: model.width + 40 });
      g.api.updateBlock({ id: "write", y: 120 });
      await new Promise<void>((done) => {
        const off = g.scene.onFrameEnd(() => {
          off();
          done();
        });
      });
      return {
        sameAnchor: block.getAnchor("extra") === anchor,
        samePort: block.requireAnchorPort("extra") === port && port.owner === anchor,
        route: g.connections.$connections.value[0]?.getViewComponent()?.connectionPoints,
      };
    });
    expect(update).toEqual({
      sameAnchor: true,
      samePort: true,
      route: [await portPoint(po, "read", "main"), await portPoint(po, "write", "main")],
    });
    const after = await portPoint(po, "read", "extra");
    expect(after.x).toBe(before.x + 40);
    expect(after.y).toBeLessThan(before.y);
    await expect(label).toHaveText("Б · 1");
    await expect(label).toHaveAttribute("aria-pressed", "true");

    await po.camera().zoomToScale(0.5);
    await expect(label).toBeHidden();
    await po.clickAt(after);
    await po.clickAt({ x: 130, y: 202 });
    await po.camera().zoomToScale(1);
    await expect(label).toHaveText("Б · 2");
    await expect(label).toHaveAttribute("aria-pressed", "false");
    await expect(run).toHaveText("Пуск · 2");

    await po.drag({ x: 130, y: 125 }, { x: 170, y: 155 });
    const moved = await portPoint(po, "read", "extra");
    expect(moved.x).toBeGreaterThan(after.x);
    expect(moved.y).toBeGreaterThan(after.y);
    await displayedPort(page, po, "read", "extra");
    await page.getByRole("button", { name: "Компактно" }).click();
    await expect(run).toBeHidden();
    await expect(label).toHaveText("Б · 2");
    await page.getByRole("button", { name: "Сменить форму" }).click();
    await expect(label).toHaveText("Б · 0");
    const point = await displayedPort(page, po, "read", "extra");
    await page.mouse.click(point.x, point.y);
    await expect(label).toHaveText("Б · 1");
    expect(await po.evaluate((g) => g.scene.$renderer.value)).toBe(renderer);
  });

  test(`${renderer}: layer drag, cancel, camera and export share the comment's live geometry`, async ({ page }) => {
    const po = await openEditor(page, renderer);
    const note = page.getByText("Проверить поля перед записью");
    const canvas = page.locator("canvas.operation-comments");
    await expect(note).toBeVisible();
    const camera = await po.camera().getState();
    expect(await exportPixel(po, notePoint)).toEqual(paper);
    const moved = { x: notePoint.x + 100, y: notePoint.y - 72 };
    await po.drag(notePoint, moved);
    await expect.poll(() => exportPixel(po, moved)).toEqual(paper);
    expect(await exportPixel(po, notePoint)).not.toEqual(paper);
    expect(await po.camera().getState()).toEqual(camera);

    const start = await screenPoint(po, moved);
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...start, y: start.y + 90 }] });
      await expect.poll(() => exportPixel(po, moved)).not.toEqual(paper);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
      await expect.poll(() => exportPixel(po, moved)).toEqual(paper);
    } finally {
      await cdp.detach();
    }

    await po.camera().panBy(-40, 20);
    await po.camera().zoomToScale(0.75);
    await page.setViewportSize({ width: 1100, height: 680 });
    await expect
      .poll(() =>
        canvas.evaluate(
          (el: HTMLCanvasElement) =>
            el.width === el.clientWidth * devicePixelRatio && el.height === el.clientHeight * devicePixelRatio
        )
      )
      .toBe(true);
    await expect.poll(() => exportPixel(po, moved)).toEqual(paper);
    const current = await screenPoint(po, moved);
    const bounds = await note.boundingBox();
    if (!bounds) throw new Error("Missing comment label");
    expect(current.x).toBeGreaterThan(bounds.x);
    expect(current.x).toBeLessThan(bounds.x + bounds.width);
    expect(current.y).toBeGreaterThan(bounds.y);
    expect(current.y).toBeLessThan(bounds.y + bounds.height);

    const removed = await po.evaluate((g, point) => {
      const layer = g.layers.getLayers().find((l) => l.getCanvas()?.classList.contains("operation-comments"));
      const target = g.getElementOverPoint(point);
      if (!layer || !target) throw new Error("Missing comment layer or hit target");
      g.detachLayer(layer);
      const stale = g.getElementOverPoint(point) === target;
      g.attachLayer(layer);
      g.attachLayer(layer);
      return { stale, mounted: target.isMounted() };
    }, moved);
    expect(removed).toEqual({ stale: false, mounted: false });
    await expect(canvas).toHaveCount(1);
    await expect(note).toHaveCount(1);
    await expect.poll(() => exportPixel(po, notePoint)).toEqual(paper);
    await po.drag(notePoint, moved);
    await expect.poll(() => exportPixel(po, moved)).toEqual(paper);
    await page.getByRole("button", { name: "Комментарий" }).click();
    await expect(canvas).toHaveCount(0);
    await expect(note).toHaveCount(0);
    expect(await exportPixel(po, moved)).not.toEqual(paper);
    expect(await po.evaluate((g, p) => g.getElementsOverPoint(p).length, moved)).toBe(0);
    await page.keyboard.down("Control");
    try {
      await po.drag({ x: 40, y: 40 }, { x: 350, y: 260 });
    } finally {
      await page.keyboard.up("Control");
    }
    expect(await po.getSelectedBlockIds()).toEqual(["read"]);
  });
}

for (const renderer of ["canvas", "webgl"] as const) {
  test(`${renderer}: port delegation, owner geometry and metadata reach the live HTML anchor`, async ({ page }) => {
    const po = await openEditor(page, renderer);
    const main = page.locator('[data-port="read-main"]');
    const extra = page.locator('[data-port="read-extra"]');
    const initial = await portPoint(po, "read", "main");

    await po.evaluate((g) => {
      const owner = g.blocks.getBlockState("read")?.getViewComponent();
      if (!owner) throw new Error("Missing port owner");
      owner.requireAnchorPort("main").delegate(owner.requireAnchorPort("extra"));
      g.api.updateBlock({ id: "read", width: 264, meta: { anchorsMeta: { extra: { size: 22 } } } });
    });
    const center = async (dot: typeof main) => {
      const box = await dot.boundingBox();
      if (!box) throw new Error("Missing port in HTML");
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    await expect(extra).toHaveCSS("width", "22px");
    await expect(main).toHaveCSS("width", "18px");
    await expect.poll(async () => Math.abs((await center(main)).y - (await center(extra)).y)).toBeLessThan(1.5);
    const route = () =>
      po.evaluate((g) => g.connections.$connections.peek()[0].getViewComponent()?.connectionPoints?.[0]);
    const delegated = await portPoint(po, "read", "extra");
    expect(delegated.x).toBe(initial.x + 40);
    expect(delegated.y).toBeGreaterThan(initial.y);
    await expect.poll(route).toEqual(delegated);

    await po.evaluate((g) =>
      g.blocks.getBlockState("read")?.getViewComponent()?.requireAnchorPort("main").undelegate()
    );
    const restored = { x: initial.x + 40, y: initial.y };
    await expect.poll(route).toEqual(restored);
    expect(await portPoint(po, "read", "main")).toEqual(restored);
    await displayedPort(page, po, "read", "main");
    const compact = page.getByRole("button", { name: "Компактно" });
    await compact.click();
    await expect(extra).toHaveCSS("width", "14px");
    await compact.click();
    await expect(extra).toHaveCSS("width", "22px");
  });

  test(`${renderer}: an active drag and queued local state terminate at removal even when the ID returns`, async ({
    page,
  }) => {
    const po = await openEditor(page, renderer);
    const label = page.getByRole("button", { name: "Выход Б" });
    await label.click();
    await expect(label).toHaveText("Б · 1");
    const from = await displayedPort(page, po, "read", "extra");
    const to = await displayedPort(page, po, "write", "extra");
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    try {
      await page.mouse.move(from.x + 40, from.y);
      await po.waitForFrames(2);
      const result = await po.evaluate(async (g) => {
        const model = g.blocks.getBlockState("read");
        const block = model?.getViewComponent();
        const old = block?.getAnchor("extra");
        if (!model || !block || !old) throw new Error("Missing original anchor");
        const anchors = model.$anchors.peek();
        let cancelled = 0;
        const stop = g.on("connection-create-cancel", () => {
          cancelled++;
        });
        old.applyClickDefault();
        g.api.updateBlock({ id: "read", anchors: anchors.filter((a) => a.id !== "extra") });
        g.api.updateBlock({ id: "read", anchors });
        await new Promise<void>((done) => {
          const off = g.scene.onFrameEnd(() => {
            off();
            done();
          });
        });
        stop();
        const live = block.getAnchor("extra");
        if (!live || block.requireAnchorPort("extra").owner !== live) throw new Error("Missing replacement");
        return {
          cancelled,
          oldMounted: old.isMounted(),
          replaced: old !== live,
          hit: g.getElementOverPoint(live.getPosition()) === live,
        };
      });
      expect(result).toEqual({ cancelled: 1, oldMounted: false, replaced: true, hit: true });
      await page.mouse.move(to.x, to.y);
    } finally {
      await page.mouse.up();
    }
    await po.waitForFrames(2);
    expect(await po.getConnections()).toHaveLength(1);
    await expect(label).toHaveText("Б · 0");
    await label.click();
    await expect(label).toHaveText("Б · 1");
    await po.drag(await portPoint(po, "read", "extra"), await portPoint(po, "write", "extra"));
    await expect.poll(() => po.getConnections()).toHaveLength(2);
  });

  test(`${renderer}: shared scene decoration moves with the comment and leaves its hit target accessible`, async ({
    page,
  }) => {
    const po = await openEditor(page, renderer);
    const shared = page.getByRole("button", { name: "Общий холст" });
    const overlay = page.locator("canvas.operation-comments");
    const caption = page.getByText("Проверить поля перед записью");
    await shared.click();
    await expect(overlay).toHaveCount(0);
    await expect(caption).toHaveCount(0);
    const mark = { x: 326, y: 336 };
    const ink = [176, 113, 37, 255];
    await expect.poll(() => exportPixel(po, mark)).toEqual(ink);
    expect(
      await po.evaluate((g, p) => {
        const target = g.getElementOverPoint(p);
        const child = target?.getChild("accent");
        return { decoration: Boolean(child), picked: g.getElementsOverPoint(p).length, fit: child?.affectsUsableRect };
      }, mark)
    ).toEqual({ decoration: true, picked: 1, fit: false });
    const moved = { x: mark.x + 72, y: mark.y - 36 };
    await po.drag(mark, moved);
    await expect.poll(() => exportPixel(po, moved)).toEqual(ink);
    expect(await exportPixel(po, mark)).not.toEqual(ink);
    await shared.click();
    await expect(overlay).toHaveCount(1);
    await expect(caption).toHaveCount(1);
    await expect.poll(() => exportPixel(po, notePoint)).toEqual(paper);
    expect(await po.evaluate((g, p) => g.getElementsOverPoint(p).length, moved)).toBe(0);
  });
}
