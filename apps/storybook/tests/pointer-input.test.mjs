// STORYBOOK_URL=http://127.0.0.1:6017 node --test apps/storybook/tests/pointer-input.test.mjs
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { chromium, devices, expect } from "@playwright/test";

let browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => browser.close());

async function open(t, id, mobile = false) {
  const page = await browser.newPage(mobile ? { ...devices["iPhone 13"], viewport: { width: 360, height: 800 } } : {});
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  const url = new URL(
    `iframe.html?id=scene-pointer-input--${id}&viewMode=story`,
    process.env.STORYBOOK_URL || "http://localhost:6006"
  );
  await page.goto(url.href);
  await expect(page.locator(".pi-card-A")).toBeVisible();
  await expect(page.locator("[aria-live=polite]")).toHaveText("Ready");
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  return page;
}

async function center(locator) {
  const box = await locator.boundingBox();
  assert(box);
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
}

async function reset(page) {
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.locator(".pi-card-A")).toBeVisible();
  await expect(page.locator("[aria-live=polite]")).toHaveText("Ready");
}

test("both card owners survive real HTML changes and distinguish interruptions", async (t) => {
  const page = await open(t, "card-drag");
  const title = page.locator(".pi-title");
  const result = page.locator(".pi-readout dd").nth(1);
  for (const owner of ["Block", "Claim"]) {
    await page.getByLabel("Drag owner").selectOption(owner);
    const label = owner === "Block" ? "Block" : "Card tool";
    for (const action of ["Replace title", "Reorder title", "Release capture", "Remove source"]) {
      await page.getByLabel("During the gesture").selectOption(action);
      await expect(title).toBeVisible();
      const original = await title.elementHandle();
      const start = await center(title);
      await drag(page, start, { x: start.x + 90, y: start.y });
      if (action.endsWith("title")) {
        await expect(title).toContainText("HTML revision 1");
        assert.equal(await original.evaluate((node) => node.isConnected), action === "Reorder title");
        assert.equal((await center(title)).x, start.x + 90);
        await expect(result).toHaveText(label + " · end");
      } else {
        await expect(result).toHaveText(label + " · cancel");
        if (action === "Remove source") await expect(title).toHaveCount(0);
      }
      await reset(page);
    }
  }
});

test("port modes exercise the layer veto and the selected tool", async (t) => {
  const page = await open(t, "connection-tools");
  for (const [mode, outcome, links] of [
    ["Connect", "Link · drop", 1],
    ["Reject source", "Released · no action", 0],
    ["Stop at anchor", "Released · no action", 0],
    ["Pan instead", "Pan tool · end", 0],
    ["Compete · no winner", "Released · no action", 0],
    ["Compete · pan wins", "Pan tool · end", 0],
    ["Compete · link wins", "Link · drop", 1],
  ]) {
    await page.getByRole("combobox", { name: "Tool" }).selectOption(mode);
    await expect(page.locator(".pi-port")).toHaveCount(2);
    const source = await center(page.getByText("OUT", { exact: true }));
    const target = await center(page.getByText("IN", { exact: true }));
    await drag(page, source, target);
    await expect(page.locator(".pi-readout dd").nth(1)).toHaveText(outcome);
    await expect(page.locator(".pi-readout dd").last()).toHaveText(String(links));
    await reset(page);
  }
});

test("Escape cancels the press and the next click works", async (t) => {
  const page = await open(t, "press-and-cancel");
  const title = page.locator(".pi-title");
  await title.hover();
  await page.mouse.down();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".pi-readout dd").nth(1)).toHaveText("Press · abort");
  await title.click();
  await expect(page.locator(".pi-readout dd").last()).toHaveText("1 / 0");
  await reset(page);
});

test("mobile navigation keeps wheel, native controls, the handle and touch separate", async (t) => {
  const page = await open(t, "touch-navigation", true);
  const input = page.getByRole("textbox");
  await input.fill("note");
  await expect(input).toHaveValue("note");
  const handle = await center(page.getByRole("button", { name: /Handle/ }));
  await drag(page, handle, { x: handle.x + 40, y: handle.y });
  await expect(page.locator(".pi-readout dd").nth(1)).toHaveText("Handle · end");
  const rect = await page.locator(".pi-scene").boundingBox();
  const y = Math.round(rect.y + rect.height - 80);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, id, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [{ x, y, id }] });
  await touch("touchStart", 1, 65);
  await touch("touchMove", 1, 105);
  await touch("touchStart", 2, 255);
  await touch("touchMove", 2, 225);
  await touch("touchEnd", 2, 225);
  await touch("touchMove", 1, 135);
  await touch("touchEnd", 1, 135);
  await expect(page.locator(".pi-trace")).toContainText("Pinch · end");
  await expect(page.locator(".pi-readout dd").nth(3)).toContainText("0.80×");
  await page.mouse.move(150, y);
  await page.mouse.wheel(0, 20);
  await expect(page.locator(".pi-readout dd").first()).toContainText("Wheel");
  await reset(page);
});

test("touch connects stacked cards and longpress does not activate a click", async (t) => {
  const links = await open(t, "connection-tools", true);
  const cdp = await links.context().newCDPSession(links);
  const source = await center(links.getByText("OUT", { exact: true }));
  const target = await center(links.getByText("IN", { exact: true }));
  for (const [type, point] of [
    ["touchStart", source],
    ["touchMove", { x: source.x + 5, y: source.y + 30 }],
    ["touchMove", target],
    ["touchEnd", target],
  ]) {
    await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [{ ...point, id: 1 }] });
  }
  await expect(links.locator(".pi-readout dd").last()).toHaveText("1");
  await reset(links);

  const activation = await open(t, "press-and-cancel", true);
  const touch = await activation.context().newCDPSession(activation);
  const title = await center(activation.locator(".pi-title"));
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [title] });
  await expect(activation.locator("[aria-live=polite]")).toHaveText("Longpress");
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(activation.locator(".pi-readout dd").last()).toHaveText("0 / 1");
  await activation.locator(".pi-title").tap();
  await expect(activation.locator(".pi-readout dd").last()).toHaveText("1 / 1");
});

test("lost link capture distinguishes the pending request from a confirmed owner and allows retry", async (t) => {
  const page = await open(t, "connection-tools", true);
  const indicator = page.locator(".pi-capture strong");
  const trace = page.locator(".pi-trace");
  const outcome = page.locator("[aria-live=polite]");
  const count = page.locator(".pi-readout dd").last();
  for (const change of ["Release capture", "Transfer capture"]) {
    await page.getByLabel("Link capture").selectOption(change);
    for (const early of [true, false]) {
      await page.getByLabel("Timing").selectOption(early ? "At start" : "During drag");
      await expect(indicator).toHaveText("Armed");
      const source = await center(page.getByText("OUT", { exact: true }));
      const target = await center(page.getByText("IN", { exact: true }));
      await page.mouse.move(source.x, source.y);
      await page.mouse.down();
      await page.mouse.move(target.x, target.y, { steps: early ? 1 : 6 });
      await page.mouse.up();
      await expect(indicator).toHaveText(
        (early ? "Pending" : "Confirmed") + (change === "Release capture" ? " · released" : " · transferred")
      );
      await expect(outcome).toHaveText("Link · cancel");
      assert.equal((await trace.innerText()).includes("Root capture"), !early);
      await expect(trace).not.toContainText("Release");
      await expect(count).toHaveText("0");
      await drag(page, source, target);
      await expect(outcome).toHaveText("Link · drop");
      await expect(count).toHaveText("1");
      await reset(page);
      await expect(indicator).toHaveText("Armed");
      await expect(count).toHaveText("0");
    }
  }
});

test("a claimed card can lose capture before confirmation and finish the next drag", async (t) => {
  const page = await open(t, "card-drag");
  await page.getByLabel("Drag owner").selectOption("Claim");
  await page.getByLabel("During the gesture").selectOption("Transfer capture");
  await page.getByLabel("Timing").selectOption("At start");
  for (const outcome of ["cancel", "end"]) {
    const start = await center(page.locator(".pi-title"));
    await drag(page, start, { x: start.x + 60, y: start.y });
    await expect(page.locator("[aria-live=polite]")).toHaveText("Card tool · " + outcome);
    await expect(page.locator(".pi-capture strong")).toHaveText("Pending · transferred");
  }
  await reset(page);
  await expect(page.locator(".pi-capture strong")).toHaveText("Armed");
});
