import path from "node:path";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { build } from "esbuild";

interface HandoverWindow {
  showHtmlBlocks(html: boolean): void;
}

interface Point {
  x: number;
  y: number;
}

/** Read the painted center of the story's pale blue run button in a screenshot of its surroundings. */
function paintedCenter(page: Page, png: Buffer): Promise<Point> {
  return page.evaluate(
    async (data): Promise<Point> => {
      const image = new Image();
      image.src = data;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Cannot read screenshot pixels");
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, image.width, image.height).data;
      let left = image.width;
      let top = image.height;
      let right = -1;
      let bottom = -1;
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          const i = (y * image.width + x) * 4;
          if (pixels[i] !== 232 || pixels[i + 1] !== 240 || pixels[i + 2] !== 254) continue;
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
      if (right - left < 20 || bottom - top < 20) throw new Error("Run button missing from screenshot");
      return { x: (left + right) / 2, y: (top + bottom) / 2 };
    },
    `data:image/png;base64,${png.toString("base64")}`
  );
}

async function loadStory(page: Page, script: string): Promise<void> {
  const bundle = await build({
    stdin: {
      resolveDir: path.resolve(__dirname, "../../../storybook/src/stories/canvas"),
      contents: `
        import React from "react";
        import {createRoot} from "react-dom/client";
        import "@gravity-ui/graph/styles.css";
        import "@gravity-ui/graph-react/styles.css";
        const root = createRoot(document.getElementById("root"));
        ${script}
      `,
    },
    bundle: true,
    write: false,
    outdir: "out",
    loader: { ".woff": "dataurl", ".woff2": "dataurl", ".svg": "dataurl" },
    define: { "process.env.NODE_ENV": '"production"' },
  });
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.setContent("<style>body{margin:0}</style><div id=root></div>");
  for (const file of bundle.outputFiles) {
    if (file.path.endsWith(".css")) await page.addStyleTag({ content: file.text });
    if (file.path.endsWith(".js")) await page.addScriptTag({ content: file.text });
  }
}

test("the scene run button keeps its painted center at HTML handover", async ({ page }, testInfo): Promise<void> => {
  await loadStory(
    page,
    `
    import {SceneInteraction} from "./sceneInteraction/sceneInteraction.stories";
    window.showHtmlBlocks = html => root.render(React.createElement(SceneInteraction, {
      html, renderer: "canvas", minimap: false,
    }));
  `
  );
  const show = (html: boolean): Promise<void> =>
    page.evaluate((value): void => (window as unknown as HandoverWindow).showHtmlBlocks(value), html);
  await show(true);
  await page.getByRole("button", { name: /Zoom to detailed/ }).click();
  const button = page.getByRole("button", { name: "Toggle Stage 1" });
  await expect(page.getByText("Stage 1 (HTML)", { exact: true })).toBeVisible();
  const box = await button.boundingBox();
  if (!box) throw new Error("Missing HTML run button");
  const clip = { x: Math.floor(box.x) - 8, y: Math.floor(box.y) - 8, width: 48, height: 48 };

  const centerInScreenshot = async (name: string): Promise<Point> => {
    const file = testInfo.outputPath(`${name}.png`);
    const png = await page.screenshot({ clip, path: file });
    await testInfo.attach(name, { path: file, contentType: "image/png" });
    return paintedCenter(page, png);
  };

  await show(false);
  await expect(button).toHaveCount(0);
  await page.evaluate(async (): Promise<void> => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  const expected = await centerInScreenshot("scene-button");

  await show(true);
  await expect(page.getByText("Stage 1 (HTML)", { exact: true })).toBeVisible();
  const wrapper = page.locator(".graph-block-wrapper", { has: button });
  // Only HTML can supply the measured fill after handover.
  await page.addStyleTag({ content: "canvas { visibility: hidden !important }" });
  for (const width of [1, 0, 5]) {
    if (width !== 1) {
      await wrapper.evaluate(
        (el: HTMLElement, border): void => el.style.setProperty("--graph-block-wrapper-border", border),
        width === 0 ? "0" : `${width}px`
      );
    }
    await expect(wrapper).toHaveCSS("border-top-width", `${width}px`);
    const center = await centerInScreenshot(`html-button-${width}px`);
    expect(Math.abs(center.x - expected.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(center.y - expected.y)).toBeLessThanOrEqual(1);
  }
});

test("the stage header and stripe keep their block coordinates", async ({ page }): Promise<void> => {
  await loadStory(
    page,
    `
    import {EtlAtScale} from "./sceneEffects/sceneEffects.stories";
    root.render(React.createElement(EtlAtScale, {
      ...EtlAtScale.args, renderer: "canvas", html: true, view: "1", blockCount: 100,
      connectionCount: 100, live: false,
    }));
  `
  );
  const stage = page.locator(".scene-stage").first();
  await expect(stage).toBeVisible();
  for (const width of [1, 0, 5]) {
    const positions = await stage.evaluate((el: HTMLElement, width): number[] => {
      el.style.setProperty("--graph-block-wrapper-border", width === 0 ? "0" : `${width}px`);
      const card = el.getBoundingClientRect();
      const scale = card.width / el.offsetWidth;
      const header = el.querySelector(".scene-stage__header")!.getBoundingClientRect();
      const stripe = el.querySelector(".scene-stage__stripe")!.getBoundingClientRect();
      // The border covers the outside of the stripe. The inner edge and header stay in place.
      return [
        header.left - card.left,
        header.top - card.top,
        stripe.right - card.left,
        stripe.left - card.left,
        stripe.top - card.top,
        card.bottom - stripe.bottom,
      ].map((n) => n / scale);
    }, width);
    [25, 13, 9, width, width, width].forEach((expected, index): void => {
      expect(positions[index]).toBeCloseTo(expected, 1);
    });
  }
});
