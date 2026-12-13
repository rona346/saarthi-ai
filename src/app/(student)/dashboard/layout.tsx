import type { ReactNode } from "react";
import { Suspense } from "react";
import { DashboardShell } from "@/features/dashboard/dashboard-shell";
import { requireVerifiedStudent } from "@/server/auth/session";

async function VerifiedDashboardShell({ children }: { children: ReactNode }) {
  await requireVerifiedStudent();
  return <DashboardShell>{children}</DashboardShell>;
}

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<p role="status">Loading your dashboard…</p>}>
      <VerifiedDashboardShell>{children}</VerifiedDashboardShell>
    </Suspense>
  );
}
