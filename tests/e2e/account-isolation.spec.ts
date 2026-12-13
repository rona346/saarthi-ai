import { expect, test, type Page } from "@playwright/test";
import {
  seedLocalE2EAccounts,
  type LocalE2EAccount,
  type LocalE2EResources,
} from "./support/local-e2e-seed";

test.describe.configure({ mode: "serial" });

let accounts: readonly LocalE2EAccount[];
let resources: LocalE2EResources;
let closeSeed: (() => Promise<void>) | undefined;
let resetRateLimit: (() => Promise<void>) | undefined;
let studentAPrivateAnswerMarker: string | undefined;

async function signIn(page: Page, account: LocalE2EAccount) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(account.email);
  await page.getByRole("textbox", { name: "Password" }).fill(account.password);
  // TEMP P2-03 diagnosis: remove this block after the Ubuntu rerun identifies the cause.
  const signInResponsePromise = page
    .waitForResponse(
      (response) => {
        try {
          return new URL(response.url()).pathname === "/api/auth/sign-in/email";
        } catch {
          return false;
        }
      },
      { timeout: 5_000 },
    )
    .catch(() => null);
  await page.getByRole("button", { name: "Sign in" }).click();
  const signInResponse = await signInResponsePromise;
  await page.waitForTimeout(0);
  const visibleError = (
    await page
      .getByRole("alert")
      .first()
      .textContent()
      .catch(() => null)
  )?.trim();
  const allowedErrors = new Set([
    "Email or password is incorrect. Check your details and try again.",
    "Too many attempts. Wait a moment and try again.",
    "Verify your email before signing in. Check your inbox or use the resend link below.",
    "Check your email and password and try again.",
    "Sign-in is temporarily unavailable. Please try again.",
    "Could not reach Saarthi. Check your connection and try again.",
  ]);
  const safeError = visibleError
    ? allowedErrors.has(visibleError)
      ? visibleError
      : "unrecognized-visible-error"
    : "none";
  console.info(
    `[P2-03 TEMP] sign-in status=${signInResponse?.status() ?? "not-observed"} ` +
      `success=${signInResponse?.ok() ?? false} path=${new URL(page.url()).pathname} ` +
      `error=${safeError}`,
  );
  await expect(page).toHaveURL(/\/account$/);
}

test.beforeAll(async () => {
  const seed = await seedLocalE2EAccounts();
  accounts = seed.accounts;
  resources = seed.resources;
  studentAPrivateAnswerMarker = seed.resources.studentAPrivateAnswerMarker;
  closeSeed = seed.close;
  resetRateLimit = seed.resetRateLimit;
});

test.beforeEach(async () => {
  await resetRateLimit?.();
});

test.afterAll(async () => {
  await closeSeed?.();
});

test("isolates account content across logout, back navigation and refresh", async ({
  page,
}) => {
  const [studentA, studentB] = accounts;
  await signIn(page, studentA);
  await expect(page.getByText(studentA.name, { exact: true })).toBeVisible();
  await expect(page.getByText(studentB.name, { exact: true })).not.toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);

  await page.goBack();
  await expect(page.locator("body")).not.toContainText(studentA.name);

  await page.goto("/account");
  await expect(page).toHaveURL(/\/login$/);
  await page.reload();
  await expect(page).toHaveURL(/\/login$/);

  await signIn(page, studentB);
  await expect(page.getByText(studentB.name, { exact: true })).toBeVisible();
  await expect(page.getByText(studentA.name, { exact: true })).not.toBeVisible();
});

test("denies Student B access to Student A's private assessment attempt", async ({
  page,
}) => {
  const [studentA, studentB] = accounts;
  await signIn(page, studentA);
  const ownResponse = await page.goto(
    `/assessment/${resources.assessmentAttemptIds.a}`,
  );
  expect(ownResponse?.status()).toBe(200);

  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);

  await signIn(page, studentB);
  await expect(page.getByText(studentB.name, { exact: true })).toBeVisible();
  const foreignResponse = await page.goto(
    `/assessment/${resources.assessmentAttemptIds.a}`,
  );
  expect(foreignResponse?.status()).toBe(404);
  expect(await foreignResponse?.text()).not.toContain(
    studentAPrivateAnswerMarker ?? "__missing-marker__",
  );
  await expect(page.locator("body")).not.toContainText(studentA.name);
  await expect(page.locator("body")).not.toContainText(
    studentAPrivateAnswerMarker ?? "__missing-marker__",
  );

  const foreignResultsResponse = await page.goto(
    `/assessment/results/${resources.assessmentAttemptIds.a}`,
  );
  expect(foreignResultsResponse?.status()).toBe(404);
  expect(await foreignResultsResponse?.text()).not.toContain(
    studentAPrivateAnswerMarker ?? "__missing-marker__",
  );
  await expect(page.locator("body")).not.toContainText(
    studentAPrivateAnswerMarker ?? "__missing-marker__",
  );
});
