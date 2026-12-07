import path from "node:path";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { build } from "esbuild";

type THandoverWindow = { showHtmlBlocks(html: boolean): void };

/** Read the painted center of the story's pale blue run button in a screenshot of its surroundings. */
function paintedCenter(page: Page, png: Buffer): Promise<{ x: number; y: number }> {
  return page.evaluate(
    async (data) => {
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

test("the scene run button keeps its painted center at HTML handover", async ({ page }, testInfo) => {
  const bundle = await build({
    stdin: {
      resolveDir: path.resolve(__dirname, "../.."),
      contents: `
        import React from "react";
        import {createRoot} from "react-dom/client";
        import "@gravity-ui/graph/styles.css";
        import "@gravity-ui/graph-react/styles.css";
        import {SceneInteraction} from "../storybook/src/stories/canvas/sceneInteraction/sceneInteraction.stories";
        const root = createRoot(document.getElementById("root"));
        window.showHtmlBlocks = html => root.render(React.createElement(SceneInteraction, {html, renderer:"canvas", minimap:false}));
      `,
    },
    bundle: true,
    write: false,
    outdir: "out",
    loader: { ".woff": "dataurl", ".woff2": "dataurl", ".svg": "dataurl" },
    define: { "process.env.NODE_ENV": '"production"' },
  });
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.setContent('<style>body{margin:0}</style><div id="root"></div>');
  for (const file of bundle.outputFiles) {
    if (file.path.endsWith(".css")) await page.addStyleTag({ content: file.text });
    if (file.path.endsWith(".js")) await page.addScriptTag({ content: file.text });
  }
  const show = (html: boolean) =>
    page.evaluate((value) => (window as unknown as THandoverWindow).showHtmlBlocks(value), html);
  await show(true);
  await page.getByRole("button", { name: /Zoom to detailed/ }).click();
  const button = page.getByRole("button", { name: "Toggle Stage 1" });
  await expect(page.getByText("Stage 1 (HTML)", { exact: true })).toBeVisible();
  const box = await button.boundingBox();
  if (!box) throw new Error("Missing HTML run button");
  const clip = { x: Math.floor(box.x) - 8, y: Math.floor(box.y) - 8, width: 48, height: 48 };

  const centerInScreenshot = async (name: string): Promise<{ x: number; y: number }> => {
    const file = testInfo.outputPath(`${name}.png`);
    const png = await page.screenshot({ clip, path: file });
    await testInfo.attach(name, { path: file, contentType: "image/png" });
    return paintedCenter(page, png);
  };

  await show(false);
  await expect(button).toHaveCount(0);
  await page.evaluate(() => new Promise(requestAnimationFrame).then(() => new Promise(requestAnimationFrame)));
  const expected = await centerInScreenshot("scene-button");

  await show(true);
  await expect(page.getByText("Stage 1 (HTML)", { exact: true })).toBeVisible();
  const wrapper = page.locator(".graph-block-wrapper", { has: button });
  for (const width of [1, 5]) {
    if (width !== 1) {
      await wrapper.evaluate(
        (el: HTMLElement, border) => el.style.setProperty("--graph-block-wrapper-border", border),
        `${width}px`
      );
    }
    await expect(wrapper).toHaveCSS("border-top-width", `${width}px`);
    const center = await centerInScreenshot(`html-button-${width}px`);
    expect(Math.abs(center.x - expected.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(center.y - expected.y)).toBeLessThanOrEqual(1);
  }
});
