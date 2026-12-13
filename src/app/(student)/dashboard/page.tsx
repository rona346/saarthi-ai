import type { Metadata } from "next";
import { Suspense } from "react";
import {
  DashboardStatus,
  StudentDashboard,
} from "@/features/dashboard/student-dashboard";
import { loadAssessmentOverview } from "@/server/assessment/store";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDashboardCareerContext } from "@/server/dashboard/career-context";
import { getDatabase } from "@/server/db/client";

export const metadata: Metadata = {
  title: "Student Dashboard | Saarthi AI",
};

async function VerifiedDashboard({
  student,
}: {
  student: { id: string; name: string };
}) {
  const data = await Promise.resolve()
    .then(() => loadAssessmentOverview(getDatabase(), student.id))
    .catch(() => null);
  if (!data) return <DashboardStatus status="unavailable" />;
  const careerContext = await getDashboardCareerContext(data.latest?.id);
  return <StudentDashboard data={data} careerContext={careerContext} />;
}

export default async function DashboardPage() {
  const student = await requireVerifiedStudent();
  return (
    <Suspense fallback={<DashboardStatus status="loading" />}>
      <VerifiedDashboard student={student} />
    </Suspense>
  );
}
