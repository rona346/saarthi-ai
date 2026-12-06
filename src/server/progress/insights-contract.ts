export type LearningActivity =
  | { kind: "diagnostic-submitted"; occurredAt: string; roleLabel: string }
  | { kind: "roadmap-saved"; occurredAt: string; roleLabel: string; revision: number }
  | { kind: "task-completed"; occurredAt: string; skillLabel: string };

export type NextStep = { explanation: string } & (
  | {
      kind: "review-roadmap";
      reason: "saved-goal-mismatch";
      basis: "saved-goal-and-active-roadmap";
      href: "/dashboard/roadmap?review=updates";
    }
  | {
      kind: "continue-task";
      reason: "first-unfinished-sequence-task";
      basis: "saved-roadmap-and-completion";
      href: "/dashboard/roadmap";
      taskKey: string;
    }
  | {
      kind: "gather-evidence";
      reason: "no-submitted-diagnostic" | "limited-diagnostic-sample";
      basis: "diagnostic-history";
      href: "/assessment";
    }
  | {
      kind: "tutor-practice";
      reason: "assessed-practice-priority" | "eligible-reviewed-practice";
      basis: "same-role-assessed-evidence" | "verified-tutor-eligibility";
      href: "/dashboard/tutor";
    }
  | {
      kind: "preview-roadmap";
      reason: "supported-goal-without-roadmap";
      basis: "saved-career-goal";
      href: "/dashboard/roadmap?preview=first";
    }
);

export type InsightSection<T> =
  { status: "ready"; value: T } | { status: "no-data" } | { status: "unavailable" };
