import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RoadmapView } from "@/features/roadmap/roadmap-view";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getStudentRoadmapVersion } from "@/server/roadmap/persistence";

export const metadata: Metadata = { title: "Saved roadmap version | Saarthi AI" };

export default async function RoadmapVersionPage({
  params,
}: {
  params: Promise<{ versionId: string }>;
}) {
  await requireVerifiedStudent();
  const { versionId } = await params;
  const saved = await getStudentRoadmapVersion(versionId);
  if (!saved) notFound();

  return (
    <div className="grid gap-4">
      <Link
        href="/dashboard/roadmap"
        className="text-primary inline-flex min-h-11 w-fit items-center text-sm font-semibold underline"
      >
        Back to career roadmap
      </Link>
      <RoadmapView
        preview={saved.preview}
        version={saved.version}
        completedTaskKeys={saved.completedTaskKeys}
        mode={saved.roadmap.archivedAt ? "archived" : "history"}
      />
    </div>
  );
}
