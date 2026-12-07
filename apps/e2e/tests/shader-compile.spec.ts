import path from "node:path";

import { expect, test } from "@playwright/test";
import { build } from "esbuild";

test("every built-in scene shader program compiles and links in WebGL2", async ({ page }) => {
  const fixture = await build({
    entryPoints: [path.resolve(__dirname, "../../../packages/graph/src/lib/scene/webgl/test/compileShaderPrograms.ts")],
    bundle: true,
    write: false,
    globalName: "sceneShaders",
  });
  await page.addScriptTag({ content: fixture.outputFiles[0].text });
  const result = await page.evaluate<{
    maxSources: number;
    effectCount: number;
    generated: number;
    linked: number;
    errors: string[];
  }>("sceneShaders.compileShaderPrograms()");
  expect(result.maxSources).toBeGreaterThanOrEqual(8);
  // Six base programs, two plain path forms, every library effect, and mixed/stock for each sampler count.
  expect(result.generated).toBe(6 + 2 + result.effectCount + 2 * result.maxSources);
  expect(result.errors).toEqual([]);
  expect(result.linked).toBe(result.generated);
});
