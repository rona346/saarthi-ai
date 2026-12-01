import type { Metadata } from "next";
import { DashboardOverview } from "@/features/dashboard/dashboard-overview";
import { DashboardShell } from "@/features/dashboard/dashboard-shell";

export const metadata: Metadata = {
  title: "Student Dashboard Demo | Saarthi AI",
  description: "Explore an example Career Sprint and student progress.",
};

export default function DashboardDemoPage() {
  return (
    <DashboardShell demo>
      <DashboardOverview />
    </DashboardShell>
  );
}
