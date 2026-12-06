import { createElement } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import DashboardPage from "@/app/(student)/dashboard/page";
import { loadAssessmentOverview } from "@/server/assessment/store";
import {
  getDashboardCareerContext,
  type CareerContext,
} from "@/server/dashboard/career-context";
import { StudentDashboard } from "./student-dashboard";

vi.mock("@/server/auth/session", () => ({
  requireVerifiedStudent: async () => ({ id: "synthetic-dashboard-owner" }),
}));
vi.mock("@/server/db/client", () => ({ getDatabase: () => ({}) }));
vi.mock("@/server/dashboard/career-context", () => ({
  getDashboardCareerContext: vi.fn(),
}));
vi.mock("@/server/assessment/store", () => ({ loadAssessmentOverview: vi.fn() }));

const date = new Date("2026-12-04T10:00:00Z");
const latest = {
  id: "synthetic-attempt",
  version: 2,
  versionId: "synthetic-data-v2",
  attemptNumber: 1,
  startedAt: date,
  submittedAt: date,
  totalPoints: 3,
  maxPoints: 5,
};
const overview: Awaited<ReturnType<typeof loadAssessmentOverview>> = {
  history: [latest],
  active: undefined,
  used: 1,
  complete: true,
  onboardingStarted: true,
  skillsSkipped: false,
  eligible: true,
  latest,
  evidence: [
    {
      skillSlug: "sql",
      skill: "SQL",
      awardedPoints: 1,
      maxPoints: 2,
      questionCount: 1,
    },
  ],
  selfReported: [{ skillSlug: "sql", skill: "SQL", confidence: 3 }],
};
const context = {
  status: "ready",
  goalLabel: "Frontend Developer",
  roadmap: { status: "different-goal", roleLabel: "Backend Developer" },
  diagnostic: { roleLabel: "Data Analyst", relation: "different-goal" },
} as const satisfies CareerContext;

function renderDashboard(data = overview, careerContext: CareerContext = context) {
  return renderToStaticMarkup(createElement(StudentDashboard, { data, careerContext }));
}

it("preserves draft, onboarding, and assessment primary-action priority", () => {
  expect(
    renderDashboard({
      ...overview,
      active: { ...latest, id: "draft", submittedAt: null },
      complete: false,
    }),
  ).toContain('href="/assessment/draft">Resume diagnostic</a>');
  expect(renderDashboard({ ...overview, complete: false })).toContain(
    'href="/onboarding">Resume onboarding</a>',
  );
  expect(
    renderDashboard({ ...overview, complete: false, onboardingStarted: false }),
  ).toContain('href="/onboarding">Start onboarding</a>');
  expect(renderDashboard({ ...overview, latest: undefined })).toContain(
    'href="/assessment">Open diagnostic</a>',
  );
  expect(renderDashboard()).toContain('href="/assessment">Open assessments</a>');
});

it("displays the saved goal, active roadmap and actual submitted diagnostic role independently", () => {
  const html = renderDashboard();
  expect(html).toMatch(/>Saved career goal<\/dt><dd[^>]*>Frontend Developer<\/dd>/);
  expect(html).toMatch(/>Active roadmap<\/dt><dd[^>]*>Backend Developer<\/dd>/);
  expect(html).toContain('href="/dashboard/roadmap?review=updates"');
  expect(html).toContain("Data Analyst · Version 2 · Attempt 1");
  expect(html).toContain("This diagnostic sampled skills for Data Analyst.");
  expect(html).toContain('href="/assessment/results/synthetic-attempt"');
  expect(html).not.toContain("Frontend Developer · Version");
});

it("keeps assessed points and sample size separate from confidence and preserves dashboard anchors", () => {
  const html = renderDashboard();
  expect(html).toContain('id="overview"');
  expect(html).toContain('id="skill-evidence"');
  expect(html).toContain("Verified assessment evidence");
  expect(html).toContain("1/2 points across 1 question");
  expect(html).toContain("Self-reported confidence");
  expect(html).toContain("Can do basic tasks independently");
  expect(html).toContain("Recent assessments");
  expect(html).toContain('href="/dashboard/progress"');
});

it("keeps empty career context distinct from unavailable data and keeps progress reachable", () => {
  const html = renderDashboard(overview, {
    status: "ready",
    goalLabel: null,
    roadmap: { status: "none" },
    diagnostic: null,
  });
  expect(html).toContain("No career goal saved yet.");
  expect(html).toContain("No active roadmap yet.");
  expect(html).not.toContain("review=updates");
  const unavailable = renderDashboard(overview, { status: "unavailable" });
  expect(unavailable).toContain("Your career context couldn’t be loaded.");
  expect(unavailable).toContain("Diagnostic assessment · Version 2");
  expect(unavailable).toContain("Verified assessment evidence");
  expect(unavailable).toContain('href="/dashboard/progress"');
});

it("passes the overview's exact result to the context reader and preserves evidence if it is unavailable", async () => {
  vi.mocked(loadAssessmentOverview).mockResolvedValueOnce(overview);
  vi.mocked(getDashboardCareerContext).mockResolvedValueOnce({ status: "unavailable" });
  const stream = await renderToReadableStream(createElement(DashboardPage));
  const html = await new Response(stream).text();
  expect(loadAssessmentOverview).toHaveBeenCalledWith(
    expect.anything(),
    "synthetic-dashboard-owner",
  );
  expect(getDashboardCareerContext).toHaveBeenCalledWith(latest.id);
  expect(html).toContain("Your career context couldn’t be loaded.");
  expect(html).toContain('href="/assessment/results/synthetic-attempt"');
  expect(html).toContain('href="/dashboard/progress"');
});
