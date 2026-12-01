import type { Metadata } from "next";
import { Suspense } from "react";
import { Surface } from "@/components/ui/surface";
import { StudentDashboard } from "@/features/dashboard/student-dashboard";
import { loadAssessmentOverview } from "@/server/assessment/store";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";

export const metadata: Metadata = {
  title: "Student Dashboard | Saarthi AI",
};

async function VerifiedDashboard() {
  const student = await requireVerifiedStudent();
  const data = await Promise.resolve()
    .then(() => loadAssessmentOverview(getDatabase(), student.id))
    .catch(() => null);
  if (!data)
    return (
      <Surface id="overview" className="p-6">
        <h1 className="text-2xl font-semibold">Student dashboard</h1>
        <p role="status" className="text-muted-foreground mt-2">
          Your progress is temporarily unavailable. Try again in a moment.
        </p>
      </Surface>
    );
  return <StudentDashboard data={data} />;
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <p id="overview" role="status">
          Loading your dashboard…
        </p>
      }
    >
      <VerifiedDashboard />
    </Suspense>
  );
}
