import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import test from "node:test";
import { measureMemory } from "./memory.mjs";

test("counts renderer collections only inside the measured window", async () => {
  const browser = await chromium.launch({ channel: "chromium", args: ["--js-flags=--expose-gc"] });
  try {
    const page = await browser.newPage();
    await page.evaluate(() => {
      window.bench = {
        async run({ mode }) {
          window.gc();
          const heapStart = await window.readBenchHeap();
          performance.mark("culling-start");
          if (mode === "pan") window.gc();
          performance.mark("culling-end");
          const heapEnd = await window.readBenchHeap();
          window.gc();
          return { heapStart, heapEnd };
        },
      };
    });
    const { pan, idle } = await measureMemory(page, ["pan", "idle"], {});
    assert.ok(pan.gc > 0);
    assert.equal(idle.gc, 0);
    assert.ok(pan.heapStart > 0 && pan.heapEnd > 0);
  } finally {
    await browser.close();
  }
});
