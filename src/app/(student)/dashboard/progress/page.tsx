import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Surface } from "@/components/ui/surface";
import {
  ProgressActivity,
  ProgressNextStep,
} from "@/features/progress/progress-insights";
import { ProgressOverview } from "@/features/progress/progress-overview";
import { getRecentLearningActivity } from "@/server/progress/activity";
import { getStudentNextStep } from "@/server/progress/next-step";
import { getStudentProgress } from "@/server/progress/read-model";
import { requireVerifiedStudent } from "@/server/auth/session";

export const metadata: Metadata = { title: "My Learning Progress | Saarthi AI" };

async function NextStep({ result }: { result: ReturnType<typeof getStudentNextStep> }) {
  return <ProgressNextStep nextStep={await result} />;
}

async function RecentActivity({
  result,
}: {
  result: ReturnType<typeof getRecentLearningActivity>;
}) {
  return <ProgressActivity activity={await result} />;
}

export async function ProgressContent() {
  await requireVerifiedStudent();
  const result = await getStudentProgress();
  if (result.status === "unauthorized") redirect("/login");
  const nextStep = result.status === "ready" ? getStudentNextStep() : null;
  const activity = result.status === "ready" ? getRecentLearningActivity() : null;

  return (
    <div className="grid gap-5">
      <Surface
        id="overview"
        tabIndex={-1}
        className="grid scroll-mt-24 gap-2 p-5 sm:p-8"
      >
        <h1 className="text-ink text-3xl font-bold tracking-tight">
          My Learning Progress
        </h1>
        <p className="text-muted-foreground">
          Review your saved roadmap work, what you showed in assessments, and how
          confident you feel about each skill.
        </p>
      </Surface>
      {result.status === "ready" ? (
        <>
          {nextStep && (
            <Suspense fallback={<ProgressNextStep />}>
              <NextStep result={nextStep} />
            </Suspense>
          )}
          <ProgressOverview progress={result.progress} />
          {activity && (
            <Suspense fallback={<ProgressActivity />}>
              <RecentActivity result={activity} />
            </Suspense>
          )}
        </>
      ) : (
        <Surface className="p-5 sm:p-6">
          <p role="status">
            Your learning progress couldn’t be loaded. Refresh this page to try again.
          </p>
        </Surface>
      )}
    </div>
  );
}

export default function ProgressPage() {
  return (
    <Suspense fallback={<p role="status">Loading your progress…</p>}>
      <ProgressContent />
    </Suspense>
  );
}
