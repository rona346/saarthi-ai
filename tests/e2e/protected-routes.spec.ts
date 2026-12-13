import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  seedLocalE2EAccounts,
  type LocalE2EAccount,
  type LocalE2EResources,
} from "./support/local-e2e-seed";

test.describe.configure({ mode: "serial" });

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
  expect(response.status()).toBe(200);
  await expect(page).toHaveURL(/\/account$/);
}

function pathFor(
  route: (typeof routes)[number],
  attemptId: string,
): { path: string; expectedPath?: RegExp; expectedStatus?: number } {
  if (route.path === "attempt") return { path: `/assessment/${attemptId}` };
  if (route.path === "results") {
    return {
      path: `/assessment/results/${resources.submittedAssessmentAttemptIds.a}`,
    };
  }
  if (route.path === "roadmap-version") {
    return { path: `/dashboard/roadmap/${randomUUID()}` };
  }
  return { path: route.path };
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

test("redirects signed-out visitors from every protected route", async ({ page }) => {
  for (const route of routes) {
    const { path } = pathFor(route, resources.assessmentAttemptIds.a);
    const response = await page.goto(path);
    expect(response?.status(), route.name).toBe(200);
    expect(new URL(page.url()).pathname, route.name).toBe("/login");
    await expect(page.locator("body"), route.name).not.toContainText(accounts[0].name);
    await expect(page.locator("body"), route.name).not.toContainText(accounts[1].name);
  }
});

test("Student A reaches every protected route without seeing Student B data", async ({
  page,
}) => {
  const [studentA, studentB] = accounts;
  await signIn(page, studentA);

  for (const route of routes) {
    const { path, expectedPath, expectedStatus } = pathFor(
      route,
      resources.assessmentAttemptIds.a,
    );
    const response = await page.goto(path);
    if (route.path === "roadmap-version") {
      await expect(
        page.getByRole("heading", { name: "404" }),
        route.name,
      ).toBeVisible();
      await expect(page.locator("body"), route.name).toContainText(
        "This page could not be found.",
      );
    } else {
      expect(response?.status(), route.name).toBe(expectedStatus ?? 200);
    }
    if (expectedPath) await expect(page).toHaveURL(expectedPath);
    else
      expect(new URL(page.url()).pathname, route.name).toBe(
        new URL(path, page.url()).pathname,
      );
    await expect(page.locator("body"), route.name).not.toContainText(studentB.name);
  }
});

test("proves populated roadmap, submitted results and private markers are owner-scoped", async ({
  page,
}) => {
  const [studentA, studentB] = accounts;
  const studentAMarkers = [
    resources.studentAPrivateRoadmapMarker,
    resources.studentAPrivateTutorMarker,
    resources.studentAPrivateProgressMarker,
    resources.studentAPrivateAnswerMarker,
  ];

  await signIn(page, studentA);
  const roadmapResponse = await page.goto(
    `/dashboard/roadmap/${resources.roadmapVersionIds.a}`,
  );
  expect(roadmapResponse?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "Frontend Developer roadmap" }),
  ).toBeVisible();
  await expect(page.locator("body")).toContainText(
    resources.studentAPrivateRoadmapMarker,
  );

  const resultsResponse = await page.goto(
    `/assessment/results/${resources.submittedAssessmentAttemptIds.a}`,
  );
  expect(resultsResponse?.status()).toBe(200);
  await expect(page.locator("body")).toContainText(
    resources.studentAPrivateAnswerMarker,
  );

  await page.goto("/dashboard/tutor");
  await expect(page.locator("body")).toContainText(
    resources.studentAPrivateTutorMarker,
  );

  await page.goto("/dashboard/progress");
  await expect(page.locator("body")).toContainText(
    resources.studentAPrivateProgressMarker,
  );

  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await signIn(page, studentB);

  for (const [path, expectedStatus] of [
    [`/dashboard/roadmap/${resources.roadmapVersionIds.a}`, 404],
    [`/assessment/results/${resources.submittedAssessmentAttemptIds.a}`, 404],
    ["/dashboard/tutor", 200],
    ["/dashboard/progress", 200],
  ] as const) {
    const response = await page.goto(path);
    const streamedNotFound =
      path === `/dashboard/roadmap/${resources.roadmapVersionIds.a}` ||
      path === `/assessment/results/${resources.submittedAssessmentAttemptIds.a}`;
    if (streamedNotFound) {
      await expect(page.getByRole("heading", { name: "404" }), path).toBeVisible();
      await expect(page.locator("body"), path).toContainText(
        "This page could not be found.",
      );
    } else {
      expect(response?.status(), path).toBe(expectedStatus);
    }
    const body = await page.locator("body").textContent();
    for (const marker of studentAMarkers) {
      expect(body, `${path} exposed a Student A private marker`).not.toContain(marker);
    }
  }
});
