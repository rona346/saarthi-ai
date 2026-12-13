import { expect, test, type Page, type Response } from "@playwright/test";
import {
  seedLocalE2EAccounts,
  type LocalE2EAccount,
  type LocalE2EResources,
} from "./support/local-e2e-seed";

test.describe.configure({ mode: "serial" });

type ResponseEvidence = {
  pathname: string;
  classification: "document" | "rsc" | "prefetch";
  status: number;
  cacheControl: string | undefined;
  vary: string | undefined;
  etag: string | undefined;
  age: string | undefined;
  contentType: string | undefined;
  body?: string;
};

function responseClassification(response: Response) {
  const request = response.request();
  const requestHeaders = request.headers();
  if (requestHeaders["next-router-prefetch"] || requestHeaders.purpose === "prefetch")
    return "prefetch" as const;
  if (requestHeaders.rsc === "1") return "rsc" as const;
  if (request.resourceType() === "document") return "document" as const;
  return null;
}

function createResponseTracker(page: Page) {
  const evidence: ResponseEvidence[] = [];
  const pending: Promise<void>[] = [];

  const listener = (response: Response) => {
    const classification = responseClassification(response);
    if (!classification) return;
    const pendingRead = (async () => {
      const url = new URL(response.url());
      const headers = response.headers();
      const entry: ResponseEvidence = {
        pathname: url.pathname,
        classification,
        status: response.status(),
        cacheControl: headers["cache-control"],
        vary: headers.vary,
        etag: headers.etag,
        age: headers.age,
        contentType: headers["content-type"],
      };
      entry.body = await response.text().catch(() => undefined);
      evidence.push(entry);
    })();
    pending.push(pendingRead);
  };

  page.on("response", listener);
  return {
    async flush() {
      await Promise.all(pending.splice(0));
      return evidence.splice(0);
    },
    dispose() {
      page.off("response", listener);
    },
  };
}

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
  expect((await responsePromise).status()).toBe(200);
  await expect(page).toHaveURL(/\/account$/);
}

async function assertNoPrivateMarker(
  page: Page,
  evidence: readonly ResponseEvidence[],
  marker: string,
  label: string,
) {
  expect(
    await page.locator("body").textContent(),
    `${label}: Student A marker rendered for Student B`,
  ).not.toContain(marker);
  for (const response of evidence) {
    expect(
      response.body ?? "",
      `${label}: Student A marker appeared in a ${response.classification} response`,
    ).not.toContain(marker);
  }
}

let accounts: readonly LocalE2EAccount[];
let resources: LocalE2EResources;
let closeSeed: (() => Promise<void>) | undefined;
let resetRateLimit: (() => Promise<void>) | undefined;

test.beforeAll(async () => {
  const seed = await seedLocalE2EAccounts();
  accounts = seed.accounts;
  resources = seed.resources;
  closeSeed = seed.close;
  resetRateLimit = seed.resetRateLimit;
});

test.beforeEach(async () => {
  await resetRateLimit?.();
});

test.afterAll(async () => {
  await closeSeed?.();
});

test("keeps personalized documents and RSC responses isolated after account switching", async ({
  page,
}, testInfo) => {
  const [studentA, studentB] = accounts;
  const marker = resources.studentAPrivateAnswerMarker;
  const tracker = createResponseTracker(page);
  const allEvidence: ResponseEvidence[] = [];

  try {
    await signIn(page, studentA);
    await page.goto(`/assessment/${resources.assessmentAttemptIds.a}`);
    const studentAEvidence = await tracker.flush();
    allEvidence.push(...studentAEvidence);
    expect(studentAEvidence.length).toBeGreaterThan(0);
    expect(
      studentAEvidence.some(({ classification }) => classification === "document"),
      "Student A assessment navigation produced no document response",
    ).toBe(true);
    expect(await page.locator("body").textContent()).toContain(marker);

    await page.goto("/account");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await signIn(page, studentB);
    await tracker.flush();

    await page.goto("/dashboard");
    const studentBHomeEvidence = await tracker.flush();
    allEvidence.push(...studentBHomeEvidence);
    expect(
      studentBHomeEvidence.some(({ classification }) => classification === "document"),
      "Student B dashboard navigation produced no document response",
    ).toBe(true);
    await assertNoPrivateMarker(
      page,
      studentBHomeEvidence,
      marker,
      "Student B dashboard",
    );

    const routes = [
      { path: "/dashboard", status: 200 },
      { path: "/dashboard/progress", status: 200 },
      { path: "/dashboard/tutor", status: 200 },
      {
        path: `/assessment/${resources.assessmentAttemptIds.a}`,
        status: 404,
      },
    ] as const;

    for (const route of routes) {
      const response = await page.goto(route.path);
      expect(response?.status(), `${route.path}: response status`).toBe(route.status);
      const routeEvidence = await tracker.flush();
      allEvidence.push(...routeEvidence);
      await assertNoPrivateMarker(page, routeEvidence, marker, route.path);
      await page.reload();
      const reloadEvidence = await tracker.flush();
      allEvidence.push(...reloadEvidence);
      await assertNoPrivateMarker(page, reloadEvidence, marker, `${route.path} reload`);
    }

    await page.goto("/dashboard");
    await page.goto("/dashboard/tutor");
    await page.goBack();
    const backEvidence = await tracker.flush();
    allEvidence.push(...backEvidence);
    await assertNoPrivateMarker(page, backEvidence, marker, "browser Back");

    const classifications = new Set(
      allEvidence.map(({ classification }) => classification),
    );
    if (!classifications.has("rsc")) {
      testInfo.annotations.push({
        type: "limitation",
        description: "No RSC navigation response was produced by the exercised routes.",
      });
    }
    if (!classifications.has("prefetch")) {
      testInfo.annotations.push({
        type: "limitation",
        description: "No prefetch response was produced by the exercised routes.",
      });
    }
    await testInfo.attach("cache-response-metadata", {
      body: JSON.stringify(
        allEvidence.map(
          ({
            pathname,
            classification,
            status,
            cacheControl,
            vary,
            etag,
            age,
            contentType,
          }) => ({
            pathname,
            classification,
            status,
            cacheControl,
            vary,
            etag,
            age,
            contentType,
          }),
        ),
      ),
      contentType: "application/json",
    });
  } finally {
    tracker.dispose();
  }
});
