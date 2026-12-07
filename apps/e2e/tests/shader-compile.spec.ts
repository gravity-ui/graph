import path from "node:path";

import { expect, test } from "@playwright/test";
import { build } from "esbuild";

// Run the compiler gate on Chromium's bundled WebGL2 implementation, including on GPU-less CI.
test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } });

test("compiles and links every built-in WebGL2 shader program", async ({ page }): Promise<void> => {
  const entry = "../../../packages/graph/src/lib/scene/webgl/test/compileShaderPrograms.ts";
  const fixture = await build({
    entryPoints: [path.resolve(__dirname, entry)],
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
  // Six base programs, two plain paths, all effects and two mixed variants per sampler count.
  expect(result.generated).toBe(6 + 2 + result.effectCount + 2 * result.maxSources);
  expect(result.errors).toEqual([]);
  expect(result.linked).toBe(result.generated);
});
