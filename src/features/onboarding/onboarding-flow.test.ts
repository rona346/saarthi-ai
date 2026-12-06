import { createElement, useActionState } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { notFound, redirect } from "next/navigation";
import { beforeEach, expect, it, vi } from "vitest";
import OnboardingPage from "@/app/(student)/onboarding/page";
import { requireVerifiedStudent } from "@/server/auth/session";
import {
  loadStudentOnboarding,
  saveStudentOnboarding,
  type StudentOnboarding,
} from "@/server/onboarding/store";
import { saveOnboardingStep } from "./actions";
import { OnboardingForm } from "./onboarding-form";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth/session", () => ({ requireVerifiedStudent: vi.fn() }));
vi.mock("@/server/db/client", () => ({ getDatabase: () => ({}) }));
vi.mock("@/server/onboarding/store", () => ({
  loadStudentOnboarding: vi.fn(),
  saveStudentOnboarding: vi.fn(),
}));
vi.mock("react", async (original) => {
  const React = await original<typeof import("react")>();
  return { ...React, useActionState: vi.fn(React.useActionState) };
});

const data = {
  profile: {
    educationLevel: "undergraduate",
    program: "BCA",
    academicStatus: "year-2",
    completedStep: 1,
    skillsSkipped: null,
  },
  targetRole: "frontend-developer",
  interests: [],
  ratings: [],
  roles: [{ slug: "frontend-developer", label: "Frontend Developer" }],
  skills: [{ slug: "html", label: "HTML" }],
} satisfies StudentOnboarding;
const load = vi.mocked(loadStudentOnboarding);
const save = vi.mocked(saveStudentOnboarding);
const authenticate = vi.mocked(requireVerifiedStudent);

beforeEach(() => {
  vi.clearAllMocks();
  authenticate.mockResolvedValue({
    id: "synthetic-onboarding-owner",
    name: "Synthetic student",
  });
  load.mockResolvedValue(data);
  save.mockResolvedValue({ ok: true });
});

async function page(step = "2", errors: unknown[] = []) {
  const stream = await renderToReadableStream(
    createElement(OnboardingPage, {
      params: Promise.resolve({}),
      searchParams: Promise.resolve({ step }),
    }),
    {
      onError: (error) => {
        errors.push(error);
      },
    },
  );
  return new Response(stream).text();
}

function submission(entries: [string, string][]) {
  const form = new FormData();
  for (const [name, value] of entries) form.append(name, value);
  return form;
}

it("identifies the current, saved, and unavailable steps using the gated step state", async () => {
  const html = await page("3");
  expect(html).toContain('href="/account">Back to account</a>');
  expect(html).toMatch(/Academic background<span[^>]*>Saved/);
  expect(html).toMatch(
    /aria-current="step"[^>]*>Career direction<span[^>]*>Current step/,
  );
  expect(html).toMatch(/Self-reported skills<span[^>]*>Not yet available/);
  expect(html).not.toContain('href="/onboarding?step=3"');
  expect(html).toContain("return to your saved values");
});

it("keeps the account return path during loading and offers retry for a failed read", async () => {
  let resolve!: (value: StudentOnboarding) => void;
  load.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const stream = await renderToReadableStream(
    createElement(OnboardingPage, {
      params: Promise.resolve({}),
      searchParams: Promise.resolve({}),
    }),
  );
  const reader = stream.getReader();
  const first = await reader.read();
  resolve(data);
  const loading = new TextDecoder().decode(first.value);
  while (!(await reader.read()).done) {
    /* Drain the resolved page. */
  }
  expect(loading).toContain('href="/account">Back to account</a>');
  expect(loading).toMatch(/role="status"[^>]*>Loading your profile…/);
  load.mockRejectedValueOnce(new Error("Private fixture details"));
  const html = await page();
  expect(html).toContain('href="/account">Back to account</a>');
  expect(html).toMatch(/href="\/onboarding\?step=2"[^>]*>Try again/);
  expect(html).not.toContain("Private fixture details");
});

it("preserves authorization and not-found signals rather than offering retry", async () => {
  const errors: unknown[] = [];
  authenticate.mockImplementationOnce(async () => redirect("/login"));
  expect(await page("2", errors)).not.toContain("Try again");
  expect(errors).toContainEqual(
    expect.objectContaining({ digest: expect.stringContaining(";/login;") }),
  );
  load.mockImplementationOnce(async () => notFound());
  expect(await page("2", errors)).not.toContain("Try again");
  expect(errors).toContainEqual(
    expect.objectContaining({ digest: expect.stringContaining(";404") }),
  );
});

it("maps recognized field and group failures and leaves store errors at form level", async () => {
  const academic = submission([
    ["step", "1"],
    ["educationLevel", "undergraduate"],
    ["program", "BCA"],
    ["academicStatus", "year-4"],
  ]);
  expect(await saveOnboardingStep({}, academic)).toMatchObject({
    fieldErrors: { academicStatus: expect.stringContaining("for your program") },
  });
  const ratingError = await saveOnboardingStep(
    {},
    submission([
      ["step", "3"],
      ["mode", "rate"],
    ]),
  );
  expect(ratingError).toMatchObject({
    fieldErrors: { ratings: expect.stringContaining("Rate at least one skill") },
  });
  expect(save).not.toHaveBeenCalled();
  save.mockResolvedValueOnce({
    ok: false,
    error: "Choose roles from the available options.",
  });
  expect(
    await saveOnboardingStep(
      {},
      submission([
        ["step", "2"],
        ["targetRole", "frontend-developer"],
      ]),
    ),
  ).toEqual({ error: "Choose roles from the available options." });
});

it("associates field and group messages while retaining the form's current values", () => {
  const actionState = vi.mocked(useActionState);
  actionState.mockReturnValueOnce([
    { fieldErrors: { academicStatus: "Choose another year." } },
    vi.fn(),
    false,
  ]);
  const academic = renderToStaticMarkup(
    createElement(OnboardingForm, { step: 1, data }),
  );
  expect(academic).toMatch(
    /name="academicStatus"[^>]*required=""[^>]*aria-invalid="true"[^>]*aria-describedby="onboarding-error-academicStatus"|name="academicStatus"[^>]*aria-invalid="true"[^>]*aria-describedby="onboarding-error-academicStatus"[^>]*required=""/,
  );
  expect(academic).toContain('value="BCA" selected=""');
  expect(academic).toContain('value="year-2" selected=""');
  actionState.mockReturnValueOnce([
    { fieldErrors: { ratings: "Rate a skill." } },
    vi.fn(),
    false,
  ]);
  const ratings = renderToStaticMarkup(
    createElement(OnboardingForm, {
      step: 3,
      data: { ...data, ratings: [{ skillSlug: "html", confidence: 3 }] },
    }),
  );
  expect(ratings).toContain('aria-describedby="onboarding-error-ratings"');
  expect(ratings).toContain('value="3" selected=""');
});

it.each([
  [
    [
      ["step", "1"],
      ["educationLevel", "undergraduate"],
      ["program", "BCA"],
      ["academicStatus", "year-2"],
    ],
    "/onboarding?step=2",
  ],
  [
    [
      ["step", "2"],
      ["targetRole", "frontend-developer"],
    ],
    "/onboarding?step=3",
  ],
  [
    [
      ["step", "3"],
      ["mode", "skip"],
    ],
    "/account",
  ],
] as [[string, string][], string][])(
  "preserves the redirect after a successful save %#",
  async (entries, target) => {
    await expect(saveOnboardingStep({}, submission(entries))).rejects.toMatchObject({
      digest: expect.stringContaining(`;${target};`),
    });
    expect(save).toHaveBeenCalledWith(
      expect.anything(),
      "synthetic-onboarding-owner",
      expect.anything(),
    );
  },
);
