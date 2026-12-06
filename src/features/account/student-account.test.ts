import { createElement, isValidElement, useState } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import AccountPage from "@/app/(student)/account/page";
import { SignOutButton } from "@/features/auth/sign-out-button";
import { readOnboardingProgress } from "@/server/onboarding/store";

const router = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  push: vi.fn(),
  prefetch: vi.fn(),
  bfcacheId: "synthetic-account",
}));
vi.mock(import("next/navigation"), async (original) => ({
  ...(await original()),
  useRouter: () => router,
}));
vi.mock(import("react"), async (original) => {
  const React = await original();
  return { ...React, useState: vi.fn(React.useState) };
});
vi.mock("@/server/auth/session", () => ({
  requireVerifiedStudent: async () => ({
    id: "synthetic-account-owner",
    name: "Synthetic student",
  }),
}));
vi.mock("@/server/db/client", () => ({ getDatabase: () => ({}) }));
vi.mock("@/server/onboarding/store", () => ({ readOnboardingProgress: vi.fn() }));

const progress = vi.mocked(readOnboardingProgress);

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

async function accountHtml() {
  const stream = await renderToReadableStream(createElement(AccountPage));
  return new Response(stream).text();
}

it("keeps the account heading and dashboard return link visible during loading", async () => {
  let resolveProgress!: (value: 0) => void;
  progress.mockReturnValueOnce(
    new Promise((resolve) => {
      resolveProgress = resolve;
    }),
  );
  const stream = await renderToReadableStream(createElement(AccountPage));
  const reader = stream.getReader();
  const first = await reader.read();
  resolveProgress(0);
  const html = new TextDecoder().decode(first.value);
  while (!(await reader.read()).done) {
    // Drain the resolved account content.
  }
  expect(html).toContain("Student account</h1>");
  expect(html).toContain('href="/dashboard">Back to dashboard</a>');
  expect(html).toContain('role="status">Checking your session…');
  expect(html).not.toContain("Synthetic student");
});

it("announces an unavailable profile without presenting it as unstarted", async () => {
  progress.mockRejectedValueOnce(new Error("Synthetic details"));
  const html = await accountHtml();
  expect(html).toContain('href="/dashboard">Back to dashboard</a>');
  expect(html).toContain('role="status"');
  expect(html).toContain("Student profile is temporarily unavailable.");
  expect(html).not.toMatch(/Start onboarding|Not started|Synthetic details/);
  expect(html).toMatch(/>Session<\/h2>[\s\S]*>Sign out<\/button>/);
});

it.each([
  [0, "Not started", "Start onboarding"],
  [2, "In progress", "Resume onboarding"],
  [3, "Complete", "Edit profile"],
] as const)(
  "shows profile and learning actions for onboarding step %s",
  async (step, status, action) => {
    progress.mockResolvedValueOnce(step);
    const html = await accountHtml();
    expect(progress).toHaveBeenLastCalledWith(
      expect.anything(),
      "synthetic-account-owner",
    );
    expect(html).toMatch(/>Profile<\/h2>[\s\S]*>Synthetic student<\/dd>/);
    expect(html).toContain(`>${status}</dd>`);
    expect(html).toMatch(
      new RegExp(`>Learning</h2>[\\s\\S]*href="/onboarding">${action}</a>`),
    );
    expect(html.includes('href="/assessment">Skill assessment</a>')).toBe(step === 3);
    expect(html).toMatch(/>Session<\/h2>[\s\S]*>Sign out<\/button>/);
  },
);

it.each([true, false])(
  "keeps the existing sign-out request and outcome (success: %s)",
  async (success) => {
    const fetch = vi.fn().mockResolvedValue({ ok: success });
    vi.stubGlobal("fetch", fetch);
    const setPending = vi.fn();
    const setError = vi.fn();
    vi.mocked(useState)
      .mockReturnValueOnce([false, setPending])
      .mockReturnValueOnce([false, setError]);
    const [button] = SignOutButton().props.children;
    if (!isValidElement<{ onClick: () => Promise<void> }>(button)) {
      throw new Error("Expected the existing sign-out button.");
    }
    const request = button.props.onClick();
    expect(setPending).toHaveBeenCalledWith(true);
    await request;
    expect(fetch).toHaveBeenCalledWith(
      "/api/auth/sign-out",
      expect.objectContaining({ method: "POST" }),
    );
    if (success) {
      expect(router.replace).toHaveBeenCalledWith("/login");
      expect(router.refresh).toHaveBeenCalledOnce();
    } else {
      expect(router.replace).not.toHaveBeenCalled();
      expect(setPending).toHaveBeenLastCalledWith(false);
      expect(setError).toHaveBeenLastCalledWith(true);
    }
  },
);
