import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";
import {
  AssessmentDate,
  AttemptHistory,
  VerifiedSkillEvidence,
} from "@/features/assessment/result-components";
import { confidenceLevels } from "@/features/onboarding/choices";
import type { loadAssessmentOverview } from "@/server/assessment/store";
import type { CareerContext } from "@/server/dashboard/career-context";

const confidenceLabels = new Map(confidenceLevels);

function DashboardHeading() {
  return (
    <div>
      <h1 className="text-ink text-3xl font-bold tracking-tight">Student dashboard</h1>
      <p className="text-muted-foreground mt-2">
        Pick up where you left off, review your diagnostic results, or see your learning
        progress.
      </p>
    </div>
  );
}

export function DashboardStatus({ status }: { status: "loading" | "unavailable" }) {
  return (
    <Surface
      id="overview"
      className="grid scroll-mt-24 justify-items-start gap-4 p-5 sm:p-8"
    >
      <DashboardHeading />
      <p role="status" className="text-muted-foreground">
        {status === "loading"
          ? "Loading your dashboard…"
          : "Your dashboard overview couldn’t be loaded."}
      </p>
      {status === "unavailable" && (
        <Button asChild variant="outline" className="h-11 px-4">
          <a href="/dashboard">Try again</a>
        </Button>
      )}
    </Surface>
  );
}

function DashboardCareerContext({ context }: { context: CareerContext }) {
  return (
    <Surface className="grid gap-3 p-5 sm:p-6">
      <h2 className="text-xl font-semibold">Career Context</h2>
      {context.status === "unavailable" ? (
        <p role="status" className="text-muted-foreground text-sm">
          Your career context couldn’t be loaded.
        </p>
      ) : (
        <>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground text-sm">Saved career goal</dt>
              <dd className="font-medium">
                {context.goalLabel ?? "No career goal saved yet."}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-sm">Active roadmap</dt>
              <dd className="font-medium">
                {context.roadmap.status === "none"
                  ? "No active roadmap yet."
                  : context.roadmap.roleLabel}
              </dd>
            </div>
          </dl>
          {context.roadmap.status === "different-goal" && (
            <div className="grid gap-1">
              <p className="text-muted-foreground text-sm">
                Your saved goal is {context.goalLabel}, and your active roadmap is for{" "}
                {context.roadmap.roleLabel}.
              </p>
              <Link
                href="/dashboard/roadmap?review=updates"
                prefetch={false}
                className="text-primary inline-flex min-h-11 w-fit items-center text-sm font-semibold underline"
              >
                Review roadmap for your saved goal
              </Link>
            </div>
          )}
        </>
      )}
    </Surface>
  );
}

export function StudentDashboard({
  data,
  careerContext = { status: "unavailable" },
}: {
  data: Awaited<ReturnType<typeof loadAssessmentOverview>>;
  careerContext?: CareerContext;
}) {
  const onboardingLabel = data.onboardingStarted
    ? "Resume onboarding"
    : "Start onboarding";
  const latest = data.latest;
  const diagnostic = careerContext.status === "ready" ? careerContext.diagnostic : null;
  return (
    <div className="grid gap-5">
      <Surface
        id="overview"
        className="grid scroll-mt-24 justify-items-start gap-4 p-5 sm:p-8"
      >
        <DashboardHeading />
        <div className="flex flex-wrap gap-3">
          {data.active ? (
            <Button asChild className="h-11 px-4">
              <Link href={`/assessment/${data.active.id}`}>Resume diagnostic</Link>
            </Button>
          ) : !data.complete ? (
            <Button asChild className="h-11 px-4">
              <Link href="/onboarding">{onboardingLabel}</Link>
            </Button>
          ) : (
            <Button asChild className="h-11 px-4">
              <Link href="/assessment">
                {data.eligible && !latest ? "Open diagnostic" : "Open assessments"}
              </Link>
            </Button>
          )}
          {data.complete && (
            <Button asChild variant="outline" className="h-11 px-4">
              <Link href="/onboarding">Edit profile</Link>
            </Button>
          )}
          <Button asChild variant="outline" className="h-11 px-4">
            <Link href="/dashboard/progress">View learning progress</Link>
          </Button>
        </div>
      </Surface>

      <DashboardCareerContext context={careerContext} />
      {latest && (
        <Surface className="grid gap-3 p-5 sm:p-6">
          <h2 className="text-xl font-semibold">Latest submitted result</h2>
          <p className="text-muted-foreground text-sm">
            {diagnostic?.roleLabel ?? "Diagnostic assessment"} · Version{" "}
            {latest.version} · Attempt {latest.attemptNumber}
            {latest.submittedAt && (
              <>
                {" "}
                · <AssessmentDate value={latest.submittedAt} />
              </>
            )}
          </p>
          <p className="text-2xl font-semibold">
            {latest.totalPoints}/{latest.maxPoints} points
          </p>
          {diagnostic?.relation === "different-goal" && (
            <p className="text-muted-foreground text-sm">
              This diagnostic sampled skills for {diagnostic.roleLabel}. Your saved
              career goal is{" "}
              {careerContext.status === "ready" && careerContext.goalLabel}.
            </p>
          )}
          <Button asChild variant="outline" className="h-11 w-fit px-4">
            <Link href={`/assessment/results/${latest.id}`}>View latest result</Link>
          </Button>
        </Surface>
      )}
      <div
        id="skill-evidence"
        className="grid scroll-mt-24 gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
      >
        <VerifiedSkillEvidence evidence={data.evidence} />
        <Surface className="grid content-start gap-3 p-5 sm:p-6">
          <h2 className="text-xl font-semibold">Self-reported confidence</h2>
          <p className="text-muted-foreground text-sm">
            These ratings come from your profile and reflect how confident you feel.
          </p>
          {data.selfReported.length ? (
            <ul className="divide-border divide-y">
              {data.selfReported.map(({ skillSlug, skill, confidence }) => (
                <li key={skillSlug} className="grid gap-1 py-2">
                  <span className="font-medium">{skill}</span>
                  <span className="text-muted-foreground text-sm">
                    {confidenceLabels.get(confidence)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">
              {data.skillsSkipped
                ? "You skipped skill ratings during onboarding."
                : "You haven’t added any skill ratings yet."}
            </p>
          )}
          {data.complete && (
            <Link
              href="/onboarding?step=3"
              className="text-primary inline-flex min-h-11 w-fit items-center text-sm font-semibold underline"
            >
              Edit skill ratings
            </Link>
          )}
        </Surface>
      </div>

      <Surface className="grid gap-2 p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Recent assessments</h2>
        <AttemptHistory attempts={data.history.slice(0, 3)} />
        <Link
          href="/assessment"
          className="text-primary inline-flex min-h-11 w-fit items-center text-sm font-semibold underline"
        >
          Go to assessment history
        </Link>
      </Surface>
    </div>
  );
}
