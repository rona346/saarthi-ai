import type { Metadata } from "next";
import Link from "next/link";
import { redirect, unstable_rethrow } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";
import { TutorWorkspace } from "@/features/tutor/tutor-workspace";
import { requireVerifiedStudent } from "@/server/auth/session";
import { loadTutorWorkspace } from "@/server/tutor/context";
import { offlineExampleQuestions } from "@/server/tutor/offline-explanation";
import { isTutorPracticeAvailable } from "@/server/tutor/practice";
import { practiceQuestionsFor } from "@/server/tutor/practice-questions";

export const metadata: Metadata = { title: "Tutor | Saarthi AI" };

export default async function TutorPage() {
  await requireVerifiedStudent();
  const workspace = await loadTutorWorkspace().catch((error: unknown) => {
    unstable_rethrow(error);
    return null;
  });
  if (workspace?.ok === false && workspace.error.code === "unauthenticated")
    redirect("/login");
  const guidance = workspace?.guidance;
  return (
    <div className="grid gap-5">
      <Surface
        id="overview"
        tabIndex={-1}
        className="grid scroll-mt-24 gap-2 p-5 sm:p-8"
      >
        <h1 className="text-ink text-3xl font-bold tracking-tight">Tutor</h1>
        <p className="text-muted-foreground">
          Get help with a topic from your learning path or try a practice question.
        </p>
      </Surface>
      {guidance && (
        <Surface className="grid justify-items-start gap-3 p-5">
          <p>
            {guidance.kind === "create-roadmap" && workspace?.ok
              ? "You can study from your saved career goal now. Create a roadmap when you’re ready for a personalized task list."
              : guidance.kind === "choose-career-goal"
                ? "Choose a supported career goal to see eligible study topics."
                : "A saved roadmap gives you personalized tasks to study."}
          </p>
          <Button asChild variant="outline" className="h-11 px-4">
            <Link href={guidance.href} prefetch={false}>
              {guidance.kind === "create-roadmap"
                ? "Preview my roadmap"
                : "Choose a career goal"}
            </Link>
          </Button>
        </Surface>
      )}
      {workspace?.ok ? (
        <TutorWorkspace
          choices={workspace.choices.map((choice) => ({
            ...choice,
            offlineExamples: offlineExampleQuestions(choice.context.skillSlug),
            practiceSupported:
              practiceQuestionsFor(choice.context.skillSlug).length > 0,
          }))}
          practiceAvailable={isTutorPracticeAvailable()}
        />
      ) : (
        guidance?.kind !== "choose-career-goal" && (
          <Surface className="grid justify-items-start gap-3 p-5">
            <p role="status">
              {workspace?.error.message ??
                "Study topics couldn’t be loaded. Refresh this page to try again."}
            </p>
            {workspace?.error.code === "stale-context" && (
              <Button asChild variant="outline" className="h-11 px-4">
                <Link href="/dashboard/roadmap">Review your roadmap</Link>
              </Button>
            )}
          </Surface>
        )
      )}
    </div>
  );
}
