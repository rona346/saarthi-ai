import { expect, test } from "@playwright/test";

test("launches the installed browser channel", async ({ page }) => {
  await page.goto("about:blank");

  await expect(page).toHaveURL("about:blank");
  await expect.poll(() => page.evaluate(() => document.readyState)).toBe("complete");
});
