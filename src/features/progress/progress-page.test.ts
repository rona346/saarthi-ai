import { createElement } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import ProgressLoading from "@/app/(student)/dashboard/progress/loading";
import { ProgressContent } from "@/app/(student)/dashboard/progress/page";
import { StudentDashboard } from "@/features/dashboard/student-dashboard";
import { getRecentLearningActivity } from "@/server/progress/activity";
import type { StudentProgress } from "@/server/progress/contract";
import { getStudentNextStep } from "@/server/progress/next-step";
import { getStudentProgress } from "@/server/progress/read-model";

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({
  requireVerifiedStudent: vi.fn().mockResolvedValue({
    id: "synthetic-progress-student",
    name: "Synthetic Student",
  }),
}));
vi.mock("@/server/progress/activity", () => ({ getRecentLearningActivity: vi.fn() }));
vi.mock("@/server/progress/next-step", () => ({ getStudentNextStep: vi.fn() }));
vi.mock("@/server/progress/read-model", () => ({ getStudentProgress: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getRecentLearningActivity).mockResolvedValue({ status: "no-data" });
  vi.mocked(getStudentNextStep).mockResolvedValue({ status: "no-data" });
});

const version = {
  id: "synthetic-frontend-v1",
  number: 1,
  roleSlug: "frontend-developer",
};
const latest = {
  source: "assessment-verified",
  submittedAt: "2026-12-04T12:00:00Z",
  awardedPoints: 7,
  maxPoints: 10,
} as const;

const ready: StudentProgress = {
  roadmap: {
    status: "ready",
    roleSlug: "frontend-developer",
    revision: 2,
    tasks: { completed: 3, total: 8, carriedForward: 1, source: "student-marked" },
    milestones: { completed: 0, total: 2 },
  },
  assessment: {
    status: "ready",
    version,
    latest,
    comparison: {
      status: "ready",
      previous: { ...latest, submittedAt: "2026-12-03T12:00:00Z", awardedPoints: 4 },
      pointChange: 3,
    },
  },
  skills: {
    status: "ready",
    items: [
      {
        skillSlug: "html",
        label: "HTML",
        tasks: { completed: 1, total: 3, carriedForward: 0, source: "student-marked" },
        assessment: {
          source: "assessment-verified",
          version,
          submittedAt: latest.submittedAt,
          status: "limited-evidence",
          roleRelevance: "different-role",
          questionCount: 1,
          awardedPoints: 0,
          maxPoints: 2,
        },
        confidence: { source: "self-reported", rating: 3, maxRating: 4 },
      },
      {
        skillSlug: "css",
        label: "CSS",
        tasks: null,
        assessment: null,
        confidence: null,
      },
    ],
  },
};

async function renderProgress() {
  const stream = await renderToReadableStream(await ProgressContent());
  await stream.allReady;
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}

it("renders the verified, owner-scoped response with accessible counts and separate evidence", async () => {
  const progress = {
    ...ready,
    ownerId: "synthetic-private-owner",
    email: "synthetic-private@example.test",
    rawAnswers: "synthetic-private-answers",
    answerKey: "synthetic-private-answer-key",
    signedTicket: "synthetic-private-ticket",
  };
  vi.mocked(getStudentProgress).mockResolvedValueOnce({
    version: 1,
    status: "ready",
    progress,
  });
  const html = await renderProgress();
  expect(getStudentProgress).toHaveBeenLastCalledWith();
  expect(html).toMatch(/<h1[^>]*>My Learning Progress<\/h1>/);
  expect(html).toContain('id="overview" tabindex="-1"');
  expect(html).toContain("Active roadmap · Revision 2");
  expect(html).toContain("3 of 8 tasks completed");
  expect(html).toContain("0 of 2 milestones completed");
  expect(html).toContain('aria-label="Roadmap tasks completed" max="8" value="3"');
  expect(html).toContain("Frontend Developer · Version 1");
  expect(html).toContain("7 of 10 points");
  expect(html).toContain("Previous comparable attempt: 4 of 10 points.");
  expect(html).toContain("+3 points since that attempt.");
  expect(html).toContain("1 of 3 tasks completed");
  expect(html).toContain("0 of 2 points across 1 question.");
  expect(html).toContain("Limited evidence for this skill.");
  expect(html).toContain("This assessment covered a different role");
  expect(html).toContain(">Assessed evidence</dt>");
  expect(html).toContain(">Self-reported confidence</dt>");
  expect(html).toContain("3 of 4 · Can do basic tasks independently");
  expect(html).toContain("No saved tasks for this skill.");
  expect(html).toContain("No submitted evidence for this skill.");
  expect(html).toContain("No confidence rating yet.");
  expect(html).not.toMatch(
    /synthetic-private|synthetic-frontend-v1|ownerId|answerKey|signedTicket/,
  );
});

it("redirects unauthorized students using the existing login route", async () => {
  vi.mocked(getStudentProgress).mockResolvedValueOnce({
    version: 1,
    status: "unauthorized",
  });
  await expect(ProgressContent()).rejects.toMatchObject({
    digest: expect.stringContaining(";/login;"),
  });
  expect(getStudentNextStep).not.toHaveBeenCalled();
  expect(getRecentLearningActivity).not.toHaveBeenCalled();
});

it("adds recent activity and an owned task link alongside existing progress", async () => {
  vi.mocked(getStudentProgress).mockResolvedValueOnce({
    version: 1,
    status: "ready",
    progress: ready,
  });
  vi.mocked(getStudentNextStep).mockResolvedValueOnce({
    status: "ready",
    value: {
      kind: "continue-task",
      reason: "first-unfinished-sequence-task",
      basis: "saved-roadmap-and-completion",
      href: "/dashboard/roadmap",
      taskKey: "frontend-developer:html:gather-evidence",
      explanation: "Continue your first unfinished task.",
    },
  });
  vi.mocked(getRecentLearningActivity).mockResolvedValueOnce({
    status: "ready",
    value: [
      {
        kind: "roadmap-saved",
        roleLabel: "Frontend Developer",
        revision: 2,
        occurredAt: latest.submittedAt,
      },
    ],
  });
  const html = await renderProgress();
  expect(html).toContain("3 of 8 tasks completed");
  expect(html).toContain("Recommended Next Step");
  expect(html).toContain("Continue your first unfinished task.");
  expect(html.indexOf("Recommended Next Step")).toBeLessThan(
    html.indexOf("Roadmap overview"),
  );
  expect(html.indexOf("Skill-wise progress")).toBeLessThan(
    html.indexOf("Recent Learning Activity"),
  );
  expect(html).toContain(
    'href="/dashboard/roadmap#roadmap-task-frontend-developer:html:gather-evidence"',
  );
  expect(html).toContain("Recent Learning Activity");
  expect(html).toContain("Saved Frontend Developer roadmap · Revision 2");
  expect(html).toContain('<time dateTime="2026-12-04">');
});

it("starts both insight reads and streams the progress overview and each insight independently", async () => {
  vi.mocked(getStudentProgress).mockResolvedValueOnce({
    version: 1,
    status: "ready",
    progress: ready,
  });
  const recommendation =
    Promise.withResolvers<Awaited<ReturnType<typeof getStudentNextStep>>>();
  const activity =
    Promise.withResolvers<Awaited<ReturnType<typeof getRecentLearningActivity>>>();
  vi.mocked(getStudentNextStep).mockReturnValueOnce(recommendation.promise);
  vi.mocked(getRecentLearningActivity).mockReturnValueOnce(activity.promise);
  const page = await ProgressContent();
  expect(getStudentNextStep).toHaveBeenCalledOnce();
  expect(getRecentLearningActivity).toHaveBeenCalledOnce();

  const stream = await renderToReadableStream(page);
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let markup = "";
  async function readUntil(text: string) {
    while (!markup.includes(text)) {
      const chunk = await reader.read();
      if (chunk.done) throw new Error(`Expected the stream to contain ${text}.`);
      markup += decoder.decode(chunk.value, { stream: true });
    }
  }
  try {
    await readUntil("Loading your recent activity…");
    expect(markup).toContain("Loading your recommended next step…");
    expect(markup.replaceAll("<!-- -->", "")).toContain("3 of 8 tasks completed");
    activity.resolve({
      status: "ready",
      value: [
        {
          kind: "task-completed",
          skillLabel: "HTML",
          occurredAt: latest.submittedAt,
        },
      ],
    });
    await readUntil("Marked a task complete · HTML");
    expect(markup).not.toContain("Your next step couldn’t be loaded.");
    recommendation.resolve({ status: "unavailable" });
    await readUntil("Your next step couldn’t be loaded.");
  } finally {
    activity.resolve({ status: "no-data" });
    recommendation.resolve({ status: "no-data" });
    await reader.cancel();
  }
});

it("handles unavailable insights independently of the progress cards", async () => {
  vi.mocked(getStudentProgress).mockResolvedValueOnce({
    version: 1,
    status: "ready",
    progress: ready,
  });
  vi.mocked(getStudentNextStep).mockResolvedValueOnce({ status: "unavailable" });
  const html = await renderProgress();
  expect(html).toContain("3 of 8 tasks completed");
  expect(html).toContain('role="status">Your next step couldn’t be loaded.');
  expect(html).toContain(
    "Your saved roadmap revisions, submitted diagnostics, and task completions will appear here.",
  );

  vi.mocked(getStudentProgress).mockResolvedValueOnce({
    version: 1,
    status: "ready",
    progress: ready,
  });
  vi.mocked(getRecentLearningActivity).mockResolvedValueOnce({ status: "unavailable" });
  const activityUnavailable = await renderProgress();
  expect(activityUnavailable).toContain("There’s no recommended next step");
  expect(activityUnavailable).toContain(
    'role="status">Recent activity couldn’t be loaded.',
  );
});

it("shows useful empty states without creating zero counts or progress indicators", async () => {
  vi.mocked(getStudentProgress).mockResolvedValueOnce({
    version: 1,
    status: "ready",
    progress: {
      roadmap: { status: "no-data" },
      assessment: { status: "no-data" },
      skills: { status: "no-data" },
    },
  });
  const html = await renderProgress();
  expect(html).toContain("No active roadmap tasks yet.");
  expect(html).toContain("No submitted assessment evidence yet.");
  expect(html).toContain("No skill progress or confidence ratings to show yet.");
  expect(html).toContain('href="/dashboard/roadmap"');
  expect(html).toContain('href="/assessment"');
  expect(html).not.toMatch(/\b0 of\b|<progress\b/);
});

it("shows a submitted score and explains why no comparable trend is shown", async () => {
  vi.mocked(getStudentProgress).mockResolvedValueOnce({
    version: 1,
    status: "ready",
    progress: {
      ...ready,
      assessment: {
        status: "ready",
        version,
        latest,
        comparison: { status: "limited-evidence" },
      },
    },
  });
  const html = await renderProgress();
  expect(html).toContain("7 of 10 points");
  expect(html).toContain("A trend needs two submitted attempts from the same version");
  expect(html).not.toContain("points since that attempt");
});

it("announces loading and unavailable states without showing partial results", async () => {
  vi.mocked(getStudentProgress).mockResolvedValueOnce({
    version: 1,
    status: "unavailable",
  });
  const html = await renderProgress();
  expect(html).toMatch(/role="status">Your learning progress couldn’t be loaded/);
  expect(html).not.toMatch(/\b0 of\b|<progress\b|Roadmap overview|Assessment evidence/);
  expect(getStudentNextStep).not.toHaveBeenCalled();
  expect(getRecentLearningActivity).not.toHaveBeenCalled();
  expect(renderToStaticMarkup(createElement(ProgressLoading))).toContain(
    'role="status">Loading your learning progress…',
  );
});

it("uses breakpoint-controlled grids with keyboard-focusable links and visible focus styles", async () => {
  vi.mocked(getStudentProgress).mockResolvedValueOnce({
    version: 1,
    status: "ready",
    progress: ready,
  });
  const html = await renderProgress();
  expect(html).toContain("xl:grid-cols-2");
  expect(html).toContain("sm:grid-cols-2");
  expect(html).toContain("2xl:grid-cols-3");
  expect(html).toMatch(
    /<a[^>]*focus-visible:ring-3[^>]*href="\/dashboard\/roadmap"[^>]*>Open my roadmap<\/a>/,
  );
  expect(html).not.toContain('tabindex="1"');
});

it("adds a dashboard link in the existing wrapping action group without replacing its actions", () => {
  const html = renderToStaticMarkup(
    createElement(StudentDashboard, {
      data: {
        onboardingStarted: true,
        complete: true,
        active: undefined,
        latest: undefined,
        eligible: true,
        used: 0,
        skillsSkipped: false,
        history: [],
        evidence: [],
        selfReported: [],
      },
    }),
  );
  expect(html).toContain("flex flex-wrap gap-3");
  expect(html).toMatch(
    /<a[^>]*focus-visible:ring-3[^>]*href="\/dashboard\/progress"[^>]*>View learning progress<\/a>/,
  );
  expect(html).toContain(">Open diagnostic</a>");
  expect(html).toContain(">Edit profile</a>");
  expect(html).toContain(">Go to assessment history</a>");
});
