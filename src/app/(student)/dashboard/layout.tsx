import type { ReactNode } from "react";
import { DashboardShell } from "@/features/dashboard/dashboard-shell";
import { requireVerifiedStudent } from "@/server/auth/session";

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  await requireVerifiedStudent();
  return <DashboardShell>{children}</DashboardShell>;
}
