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

const confidenceLabels = new Map(confidenceLevels);

export function StudentDashboard({
  data,
}: {
  data: Awaited<ReturnType<typeof loadAssessmentOverview>>;
}) {
  const onboardingLabel = data.onboardingStarted
    ? "Resume onboarding"
    : "Start onboarding";
  const latest = data.latest;
  return (
    <div className="grid gap-5">
      <Surface
        id="overview"
        className="grid scroll-mt-24 justify-items-start gap-4 p-5 sm:p-8"
      >
        <div>
          <h1 className="text-ink text-3xl font-bold tracking-tight">
            Student dashboard
          </h1>
          <p className="text-muted-foreground mt-2">
            See your diagnostic results, pick up a draft, and choose what to practise
            next.
          </p>
        </div>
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
        </div>
      </Surface>

      {latest && (
        <Surface className="grid gap-3 p-5 sm:p-6">
          <h2 className="text-xl font-semibold">Latest submitted result</h2>
          <p className="text-muted-foreground text-sm">
            Frontend Developer · Version {latest.version} · Attempt{" "}
            {latest.attemptNumber}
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
          <h2 className="text-xl font-semibold">Self-reported skills</h2>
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
