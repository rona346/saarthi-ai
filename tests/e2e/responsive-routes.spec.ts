import { randomUUID } from "node:crypto";
import { expect, test, type Page, type ViewportSize } from "@playwright/test";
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
] as const satisfies readonly (ViewportSize & { name: string })[];

const routes = [
  { name: "dashboard", path: "/dashboard" },
  { name: "account", path: "/account" },
  { name: "onboarding", path: "/onboarding" },
  { name: "assessment", path: "/assessment" },
  { name: "assessment attempt", path: "attempt" },
  { name: "assessment results", path: "results" },
  { name: "active roadmap", path: "/dashboard/roadmap" },
  { name: "roadmap version", path: "roadmap-version" },
  { name: "Tutor", path: "/dashboard/tutor" },
  { name: "progress", path: "/dashboard/progress" },
] as const;

let accounts: readonly LocalE2EAccount[];
let resources: LocalE2EResources;
let resetRateLimit: (() => Promise<void>) | undefined;
let closeSeed: (() => Promise<void>) | undefined;

async function signIn(page: Page, account: LocalE2EAccount) {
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
  const response = await responsePromise;
  expect(response.status(), "Student A sign-in response").toBe(200);
  await expect(page).toHaveURL(/\/account$/);
}

function pathFor(route: (typeof routes)[number], attemptId: string) {
  if (route.path === "attempt") return `/assessment/${attemptId}`;
  // The local seed has no submitted attempt, so results exercises its draft redirect.
  if (route.path === "results") return `/assessment/results/${attemptId}`;
  // An unknown UUID intentionally verifies the rendered not-found state, not a populated RoadmapView.
  if (route.path === "roadmap-version") return `/dashboard/roadmap/${randomUUID()}`;
  return route.path;
}

async function expectResponsiveBounds(
  page: Page,
  label: string,
  viewport: ViewportSize,
) {
  const main = page.locator("main");
  const container = (await main.count()) > 0 ? main : page.locator("body");
  const bounds = await container.evaluate((content) => {
    const viewportWidth = document.documentElement.clientWidth;
    const elements = [
      content,
      ...Array.from(
        content.querySelectorAll<HTMLElement>("a,button,input,textarea,select"),
      ),
    ];
    const overflowing = elements
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => ({
        tag: element.tagName.toLowerCase(),
        label:
          element.getAttribute("aria-label") ??
          element.textContent?.trim().slice(0, 40),
        left: element.getBoundingClientRect().left,
        right: element.getBoundingClientRect().right,
      }))
      .filter(({ left, right }) => left < -1 || right > viewportWidth + 1);
    const mainBounds = content.getBoundingClientRect();
    return {
      viewportWidth,
      mainLeft: mainBounds.left,
      mainRight: mainBounds.right,
      overflowing,
    };
  });

  expect(
    bounds.overflowing,
    `${label}: visible main content/control exceeds ${viewport.width}px viewport`,
  ).toEqual([]);
  expect(
    bounds.mainLeft,
    `${label}: main starts outside viewport`,
  ).toBeGreaterThanOrEqual(-1);
  expect(bounds.mainRight, `${label}: main exceeds viewport`).toBeLessThanOrEqual(
    bounds.viewportWidth + 1,
  );
}

async function expectDashboardNavigation(page: Page, label: string, width: number) {
  if (width >= 1024) {
    await expect(page.locator("aside"), `${label}: desktop sidebar`).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Open dashboard navigation" }),
      `${label}: mobile navigation trigger should be hidden`,
    ).toBeHidden();
  } else {
    await expect(
      page.locator("aside"),
      `${label}: desktop sidebar should be hidden`,
    ).toBeHidden();
    await expect(
      page.getByRole("button", { name: "Open dashboard navigation" }),
      `${label}: mobile navigation trigger`,
    ).toBeVisible();
  }
}

test.beforeAll(async () => {
  const seed = await seedLocalE2EAccounts();
  accounts = seed.accounts;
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
  for (const route of routes) {
    test(`${viewport.name} ${viewport.width}x${viewport.height} — ${route.name}`, async ({
      page,
    }) => {
      const label = `${route.name} at ${viewport.name} (${viewport.width}x${viewport.height})`;
      await page.setViewportSize(viewport);
      await signIn(page, accounts[0]);

      const path = pathFor(route, resources.assessmentAttemptIds.a);
      const response = await page.goto(path);

      if (route.path === "roadmap-version") {
        await expect(page.getByRole("heading", { name: "404" }), label).toBeVisible();
        await expect(page.locator("body"), label).toContainText(
          "This page could not be found.",
        );
      } else {
        expect(response?.status(), `${label}: route response`).toBe(200);
        if (route.path === "results")
          await expect(page).toHaveURL(
            new RegExp(`/assessment/${resources.assessmentAttemptIds.a}$`),
          );
        else
          await expect(page).toHaveURL(new RegExp(`${path.replaceAll("/", "\\/")}$`));

        await expect(page.locator("main h1"), `${label}: main heading`).toBeVisible();
      }

      await expect(page.locator("body"), label).not.toContainText(accounts[1].name);
      if (route.path.startsWith("/dashboard"))
        await expectDashboardNavigation(page, label, viewport.width);
      await expectResponsiveBounds(page, label, viewport);
    });
  }
}
