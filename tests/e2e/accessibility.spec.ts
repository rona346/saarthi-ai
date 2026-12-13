import { expect, test, type Page } from "@playwright/test";
import {
  seedLocalE2EAccounts,
  type LocalE2EAccount,
  type LocalE2EResources,
} from "./support/local-e2e-seed";

test.describe.configure({ mode: "serial" });

const viewports = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "mobile", width: 375, height: 812 },
] as const;

let account: LocalE2EAccount;
let resources: LocalE2EResources;
let resetRateLimit: (() => Promise<void>) | undefined;
let closeSeed: (() => Promise<void>) | undefined;

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(account.email);
  await page.getByRole("textbox", { name: "Password" }).fill(account.password);
  const responsePromise = page.waitForResponse(
    (response) => {
      try {
        return new URL(response.url()).pathname === "/api/auth/sign-in/email";
      } catch {
        return false;
      }
    },
    { timeout: 5_000 },
  );
  await page.getByRole("button", { name: "Sign in" }).click();
  expect((await responsePromise).status(), "Student A sign-in response").toBe(200);
  await expect(page).toHaveURL(/\/account$/);
}

async function focusWithKeyboard(page: Page, selector: string) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const focused = await page.evaluate((target) => {
      const element = document.activeElement;
      return element instanceof HTMLElement && element.matches(target);
    }, selector);
    if (focused) return;
    await page.keyboard.press("Tab");
  }
  throw new Error(`Keyboard focus did not reach ${selector}`);
}

async function expectFocusIndicator(page: Page, selector: string, label: string) {
  const focus = await page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        outlineColor: style.outlineColor,
        boxShadow: style.boxShadow,
        borderColor: style.borderColor,
      };
    });
  const hasOutline = focus.outlineStyle !== "none" && focus.outlineWidth !== "0px";
  const hasRing = focus.boxShadow !== "none";
  expect(
    hasOutline || hasRing,
    `${label}: focused control has no visible indicator`,
  ).toBe(true);
}

type Rgba = { r: number; g: number; b: number; a: number };

function parseColor(value: string): Rgba | null {
  const normalized = value.trim().toLowerCase();
  const rgb = normalized.match(
    /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/,
  );
  if (rgb) {
    return {
      r: Number(rgb[1]),
      g: Number(rgb[2]),
      b: Number(rgb[3]),
      a: rgb[4] === undefined ? 1 : Number(rgb[4]),
    };
  }
  const hex = normalized.match(/^#([\da-f]{6}|[\da-f]{8})$/);
  if (!hex) return null;
  const digits = hex[1];
  return {
    r: Number.parseInt(digits.slice(0, 2), 16),
    g: Number.parseInt(digits.slice(2, 4), 16),
    b: Number.parseInt(digits.slice(4, 6), 16),
    a: digits.length === 8 ? Number.parseInt(digits.slice(6), 16) / 255 : 1,
  };
}

function composite(foreground: Rgba, background: Rgba): Rgba {
  const alpha = foreground.a + background.a * (1 - foreground.a);
  if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r:
      (foreground.r * foreground.a + background.r * background.a * (1 - foreground.a)) /
      alpha,
    g:
      (foreground.g * foreground.a + background.g * background.a * (1 - foreground.a)) /
      alpha,
    b:
      (foreground.b * foreground.a + background.b * background.a * (1 - foreground.a)) /
      alpha,
    a: alpha,
  };
}

function luminance(color: Rgba) {
  const channel = (value: number) => {
    const normalized = value / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b)
  );
}

function contrast(first: Rgba, second: Rgba) {
  const lighter = Math.max(luminance(first), luminance(second));
  const darker = Math.min(luminance(first), luminance(second));
  return (lighter + 0.05) / (darker + 0.05);
}

async function measureControlContrast(page: Page, selector: string, label: string) {
  const controls = page.locator(selector);
  const count = await controls.count();
  if (count === 0) {
    test.info().annotations.push({
      type: "limitation",
      description: `${label}: no matching rendered control in the existing synthetic fixture`,
    });
    return;
  }

  for (let index = 0; index < count; index += 1) {
    const control = controls.nth(index);
    const colors = await control.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        borderColor: style.borderColor,
        backgroundColor: style.backgroundColor,
        textColor: style.color,
        outlineColor: style.outlineColor,
        outlineWidth: style.outlineWidth,
        outlineStyle: style.outlineStyle,
      };
    });
    const border = parseColor(colors.borderColor);
    const background = parseColor(colors.backgroundColor);
    expect(
      border,
      `${label} control ${index}: border color was not parseable`,
    ).not.toBeNull();
    expect(
      background,
      `${label} control ${index}: background color was not parseable`,
    ).not.toBeNull();
    const renderedBorder = border!.a < 1 ? composite(border!, background!) : border!;
    const borderRatio = contrast(renderedBorder, background!);
    expect(
      borderRatio,
      `${label} control ${index}: border/background contrast ${borderRatio.toFixed(2)} is below 3:1`,
    ).toBeGreaterThanOrEqual(3);

    await control.focus();
    const focused = await control.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        borderColor: style.borderColor,
        outlineColor: style.outlineColor,
        outlineWidth: style.outlineWidth,
        outlineStyle: style.outlineStyle,
      };
    });
    const focusColor = parseColor(
      focused.outlineStyle !== "none" && focused.outlineWidth !== "0px"
        ? focused.outlineColor
        : focused.borderColor,
    );
    expect(
      focusColor,
      `${label} control ${index}: focus color was not parseable`,
    ).not.toBeNull();
    const renderedFocus =
      focusColor!.a < 1 ? composite(focusColor!, background!) : focusColor!;
    const focusRatio = contrast(renderedFocus, background!);
    expect(
      focusRatio,
      `${label} control ${index}: focus contrast ${focusRatio.toFixed(2)} is below 3:1`,
    ).toBeGreaterThanOrEqual(3);
  }
}

test.beforeAll(async () => {
  const seed = await seedLocalE2EAccounts();
  account = seed.accounts[0];
  resources = seed.resources;
  resetRateLimit = seed.resetRateLimit;
  closeSeed = seed.close;
});

test.beforeEach(async () => {
  await resetRateLimit?.();
});

test.afterAll(async () => {
  await closeSeed?.();
});

for (const viewport of viewports) {
  test.describe(`${viewport.name} ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test("supports keyboard skip-link and visible focus", async ({ page }) => {
      await signIn(page);
      await page.goto("/dashboard");
      await focusWithKeyboard(page, 'a[href="#student-main"]');
      await expect(page.locator('a[href="#student-main"]')).toBeVisible();
      await expect(page.locator('a[href="#student-main"]')).toBeFocused();
      await expectFocusIndicator(
        page,
        'a[href="#student-main"]',
        "dashboard skip link",
      );
      await page.keyboard.press("Enter");
      await expect(page.locator("#student-main")).toBeFocused();

      await page.goto("/onboarding");
      await focusWithKeyboard(page, "select");
      await expectFocusIndicator(page, "select", "onboarding select");
    });

    test("manages mobile drawer and disclosure behavior", async ({ page }) => {
      test.skip(
        viewport.width >= 1024,
        "The dashboard drawer is only rendered below the lg breakpoint.",
      );
      await signIn(page);
      await page.goto("/dashboard");
      const trigger = page.getByRole("button", { name: "Open dashboard navigation" });
      await trigger.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Dashboard navigation" });
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole("button", { name: "Close navigation" }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();

      await page.goto("/dashboard/tutor");
      const details = page.locator("details").first();
      if ((await page.locator("details").count()) === 0) {
        test.info().annotations.push({
          type: "limitation",
          description:
            "Tutor disclosure is unavailable with the existing synthetic fixture.",
        });
        return;
      }
      const summary = details.locator("summary");
      await summary.focus();
      await page.keyboard.press("Enter");
      await expect(details).toHaveAttribute("open", "");
      await page.keyboard.press("Enter");
      await expect(details).not.toHaveAttribute("open", "");
    });

    test("exposes non-empty status and alert announcements", async ({ page }) => {
      await signIn(page);
      for (const path of [
        "/onboarding",
        "/assessment",
        "/dashboard/tutor",
        "/dashboard/progress",
      ]) {
        await page.goto(path);
        const regions = page.locator('main [role="status"], main [role="alert"]');
        if ((await regions.count()) === 0) {
          test.info().annotations.push({
            type: "limitation",
            description: `${path}: no application status or alert state is active in the existing fixture`,
          });
          continue;
        }
        for (let index = 0; index < (await regions.count()); index += 1) {
          await expect(
            regions.nth(index),
            `${path} announcement ${index}`,
          ).not.toBeEmpty();
        }
      }
    });

    test("measures rendered onboarding, assessment and Tutor control contrast", async ({
      page,
    }) => {
      await signIn(page);
      await page.goto("/onboarding");
      await measureControlContrast(
        page,
        "select, input:not([type=hidden]):not([type=checkbox]):not([type=radio])",
        "onboarding",
      );

      await page.goto(`/assessment/${resources.assessmentAttemptIds.a}`);
      await measureControlContrast(
        page,
        "input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea",
        "assessment",
      );

      await page.goto("/dashboard/tutor");
      await measureControlContrast(page, "select, textarea", "Tutor");
    });
  });
}
