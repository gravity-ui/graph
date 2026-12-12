import type { Page } from "@playwright/test";

// macOS WebKit opens a native menu on Control-click or a right-button chord,
// swallowing subsequent moves and the release. Opt in only in suites exercising these drags.
export async function preventWebKitContextMenu({
  page,
  browserName,
}: {
  page: Page;
  browserName: string;
}): Promise<void> {
  if (browserName === "webkit") {
    await page.addInitScript(() => document.addEventListener("contextmenu", (event) => event.preventDefault()));
  }
}
