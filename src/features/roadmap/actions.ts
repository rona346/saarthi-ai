"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { applyStudentRoadmapAdaptation } from "@/server/roadmap/adaptation-service";
import {
  completeStudentRoadmapTask,
  saveStudentInitialRoadmap,
} from "@/server/roadmap/persistence";

export type CompletionState = { completed?: true; error?: string };
export type InitialRoadmapSaveState = {
  status: "idle" | "stale" | "already-saved" | "failed";
};

export async function confirmInitialRoadmap(
  request: unknown,
): Promise<InitialRoadmapSaveState> {
  try {
    const result = await saveStudentInitialRoadmap(request, { requireReview: true });
    if (result.status === "conflict" && result.reason === "active-roadmap-exists")
      return { status: "already-saved" };
    if (result.status === "conflict" || result.status === "no-supported-saved-goal")
      return { status: "stale" };
    if (result.status !== "saved") return { status: "failed" };
    revalidatePath("/dashboard/roadmap");
  } catch (error) {
    unstable_rethrow(error);
    return { status: "failed" };
  }
  redirect("/dashboard/roadmap");
}
export type AdaptationApplyState =
  | { status: "idle" | "stale" | "failed" }
  | { status: "saved"; role: string; revision: number };

export async function confirmRoadmapRevision(
  request: unknown,
): Promise<AdaptationApplyState> {
  try {
    const result = await applyStudentRoadmapAdaptation(request);
    if (result.status === "conflict") return { status: "stale" };
    if (result.status !== "saved") return { status: "failed" };
    revalidatePath("/dashboard/roadmap");
    return {
      status: "saved",
      role: result.version.targetRoleLabel,
      revision: result.version.revision,
    };
  } catch (error) {
    unstable_rethrow(error);
    return { status: "failed" };
  }
}

export async function completeRoadmapTask(
  _state: CompletionState,
  form: FormData,
): Promise<CompletionState> {
  try {
    const result = await completeStudentRoadmapTask(
      { versionId: form.get("versionId"), taskKey: form.get("taskKey") },
      { activeVersionOnly: true },
    );
    if (result.status !== "completed") {
      return {
        error: "This task is unavailable. Return to your roadmap and try again.",
      };
    }
    revalidatePath("/dashboard/roadmap");
    return { completed: true };
  } catch (error) {
    unstable_rethrow(error);
    return { error: "We couldn’t confirm the completion. Try again in a moment." };
  }
}
