import { Dialog } from "radix-ui";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { usePathname } from "next/navigation";
import { MobileDrawer } from "@/components/ui/mobile-drawer";
import { DashboardNavLinks, StudentDashboardNav } from "./dashboard-nav";
import { DashboardShell } from "./dashboard-shell";
import { DashboardStatus, StudentDashboard } from "./student-dashboard";

vi.mock(import("next/navigation"), async (original) => ({
  ...(await original()),
  usePathname: vi.fn(),
}));

const pathname = vi.mocked(usePathname);

beforeEach(() => {
  pathname.mockReturnValue("/dashboard");
});

function navigation(path: string, mobile = false) {
  pathname.mockReturnValue(path);
  const nav = createElement(StudentDashboardNav, { mobile });
  return renderToStaticMarkup(mobile ? createElement(Dialog.Root, null, nav) : nav);
}

function linkTag(html: string, href: string) {
  return html.match(/<a\b[^>]*>/g)?.find((tag) => tag.includes(`href="${href}"`));
}

it.each([false, true])(
  "shows the existing student destinations and Progress (mobile: %s)",
  (mobile) => {
    const html = navigation("/dashboard/progress", mobile);
    expect(linkTag(html, "/dashboard/progress")).toContain('aria-current="page"');
    expect(html).toContain("My Learning Progress");
    for (const destination of [
      "/dashboard#overview",
      "/dashboard#skill-evidence",
      "/dashboard/roadmap",
      "/dashboard/tutor",
      "/assessment",
      "/account",
    ])
      expect(html).toContain(`href="${destination}"`);
    expect(html).not.toMatch(/href="#career-journey"|href="#progress"/);
    expect(html.match(/aria-current=/g)).toHaveLength(1);
    if (mobile) expect(html).toContain("Back to website");
  },
);

it("identifies Overview as the current dashboard page and keeps Skill evidence a section link", () => {
  const html = navigation("/dashboard");
  expect(linkTag(html, "/dashboard#overview")).toContain('aria-current="page"');
  const sectionLink = linkTag(html, "/dashboard#skill-evidence");
  expect(sectionLink).toBeDefined();
  expect(sectionLink).not.toContain("aria-current=");
  expect(html.match(/aria-current=/g)).toHaveLength(1);
});

it.each([
  ["/dashboard/roadmap/fixture-revision", "/dashboard/roadmap"],
  ["/assessment/results/fixture-attempt", "/assessment"],
])(
  "identifies the parent section of %s without calling it the current page",
  (path, parent) => {
    const html = navigation(path, true);
    expect(linkTag(html, parent)).toContain('aria-current="location"');
    expect(html).not.toContain('aria-current="page"');
    expect(html.match(/aria-current=/g)).toHaveLength(1);
  },
);

it("does not mark a route with a similar prefix as current", () => {
  expect(navigation("/dashboard/roadmap-example")).not.toContain("aria-current=");
});

it("preserves the separate demo menu and skip target", () => {
  const html = renderToStaticMarkup(
    DashboardShell({
      demo: true,
      children: createElement("h1", { id: "overview" }, "Demo"),
    }),
  );
  expect(html).toContain('href="#overview"');
  for (const destination of [
    "#onboarding",
    "#assessment",
    "#career-intelligence",
    "#roadmap",
    "#tutor",
    "#practice",
    "#progress",
    "#account",
  ])
    expect(html).toContain(`href="${destination}"`);
  expect(html).toContain('href="#progress"');
  expect(html).not.toMatch(
    /href="\/dashboard\/progress"|href="\/assessment"|href="\/dashboard\/tutor"|id="student-main"|aria-current=/,
  );
});

it("keeps the Radix drawer trigger keyboard-focusable and labelled", () => {
  const html = renderToStaticMarkup(
    MobileDrawer({
      label: "Dashboard navigation",
      children: createElement(DashboardNavLinks, { mobile: true }),
    }),
  );
  expect(html).toMatch(
    /<button[^>]*type="button"[^>]*aria-haspopup="dialog"[^>]*aria-expanded="false"/,
  );
  expect(html).toContain('aria-label="Open dashboard navigation"');
  expect(html).toContain("focus-visible:ring-3");
  expect(html).not.toMatch(/<button[^>]*\s(?:disabled(?:[=\s>])|tabindex="-1")/);
});

const ready = createElement(StudentDashboard, {
  data: {
    onboardingStarted: false,
    complete: false,
    active: undefined,
    latest: undefined,
    eligible: false,
    used: 0,
    skillsSkipped: false,
    history: [],
    evidence: [],
    selfReported: [],
  },
});

it.each([
  ["ready", ready, "Start onboarding"],
  [
    "loading",
    createElement(DashboardStatus, { status: "loading" }),
    "Loading your dashboard…",
  ],
  [
    "unavailable",
    createElement(DashboardStatus, { status: "unavailable" }),
    "Try again",
  ],
] as const)(
  "keeps a single focusable skip target and heading when the dashboard is %s",
  (_state, child, text) => {
    const html = renderToStaticMarkup(DashboardShell({ children: child }));
    expect(html).toContain('href="#student-main"');
    expect(html).toContain("Skip to main content");
    expect(html).toMatch(/<main id="student-main" tabindex="-1"/);
    expect(html.match(/id="student-main"/g)).toHaveLength(1);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toMatch(/<h1[^>]*>Student dashboard<\/h1>/);
    expect(html).toContain(text);
    if (_state !== "ready") expect(html).toContain('role="status"');
    if (_state === "unavailable")
      expect(html).toMatch(/<a\b[^>]*href="\/dashboard"[^>]*>Try again<\/a>/);
  },
);
