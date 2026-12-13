import type { Metadata } from "next";
import {
  InitialRoadmapPreview,
  loadInitialRoadmapPreview,
} from "@/features/roadmap/initial-roadmap-preview";
import {
  loadRoadmapAdaptationReview,
  RoadmapAdaptationPanel,
} from "@/features/roadmap/roadmap-adaptation-panel";
import {
  RoadmapEmpty,
  RoadmapHistory,
  RoadmapView,
} from "@/features/roadmap/roadmap-view";
import {
  getStudentActiveRoadmap,
  getStudentRoadmapHistory,
} from "@/server/roadmap/persistence";
import { getStudentRoadmapPreview } from "@/server/roadmap/preview";
import { requireVerifiedStudent } from "@/server/auth/session";

export const metadata: Metadata = { title: "Career roadmap | Saarthi AI" };

export default async function RoadmapPage({
  searchParams,
}: {
  searchParams?: Promise<{ review?: string | string[]; preview?: string | string[] }>;
}) {
  await requireVerifiedStudent();
  const active = await getStudentActiveRoadmap();
  const history = await getStudentRoadmapHistory();
  if (!active) {
    const firstReview =
      (await searchParams)?.preview === "first"
        ? await loadInitialRoadmapPreview()
        : null;
    const preview = firstReview ?? (await getStudentRoadmapPreview());
    return (
      <div className="grid gap-5">
        {firstReview?.status === "ready" ? (
          <InitialRoadmapPreview review={firstReview} />
        ) : (
          <RoadmapEmpty
            supported={preview.status === "ready"}
            previewIssue={
              preview.status === "stale-preview"
                ? "stale"
                : preview.status === "unavailable"
                  ? "failed"
                  : undefined
            }
          />
        )}
        <RoadmapAdaptationPanel active={null} />
        {history.length > 0 && <RoadmapHistory versions={history} />}
      </div>
    );
  }

  const version = active.versions[0];
  const review =
    (await searchParams)?.review === "updates"
      ? await loadRoadmapAdaptationReview()
      : undefined;
  return (
    <div className="grid gap-5">
      <RoadmapView
        preview={active.preview}
        version={version}
        completedTaskKeys={active.completedTaskKeys}
        mode="active"
      />
      <RoadmapAdaptationPanel
        active={{ versionId: version.id, preview: active.preview }}
        review={review}
      />
      <RoadmapHistory versions={history} currentVersion={version} />
    </div>
  );
}
