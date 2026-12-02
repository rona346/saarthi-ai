import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { assessmentAttempts } from "@/server/db/schema/assessment";
import { studentSelfReportedSkills } from "@/server/db/schema/student";
import { getAuthEnv } from "@/server/env";
import {
  evaluateRoadmapAdaptation,
  roadmapAdaptationPolicyV1,
  type RoadmapAdaptationDecision,
} from "./adaptation";
import type { RoadmapPreview } from "./contract";
import {
  getStudentActiveRoadmap,
  persistReviewedRoadmapAdaptation,
} from "./persistence";
import { getStudentRoadmapPreview } from "./preview";

type ReadDatabase = Pick<ReturnType<typeof getDatabase>, "select">;
type Proposal = Extract<RoadmapAdaptationDecision, { status: "propose-revision" }>;
type ActiveInput = {
  versionId: string;
  preview: RoadmapPreview;
  completedTaskKeys: readonly string[];
};

async function latestSubmittedAttemptId(db: ReadDatabase, ownerId: string) {
  // Match the M4 evidence reader's ordering. Submitted attempts and their evidence are immutable in the app.
  const [latest] = await db
    .select({ id: assessmentAttempts.id })
    .from(assessmentAttempts)
    .where(
      and(
        eq(assessmentAttempts.userId, ownerId),
        isNotNull(assessmentAttempts.submittedAt),
      ),
    )
    .orderBy(
      desc(assessmentAttempts.submittedAt),
      desc(assessmentAttempts.attemptNumber),
      desc(assessmentAttempts.id),
    )
    .limit(1);
  return latest?.id ?? null;
}

async function loadFreshCandidate(ownerId: string) {
  const attemptId = await latestSubmittedAttemptId(getDatabase(), ownerId);
  const generated = await getStudentRoadmapPreview();
  return {
    attemptId,
    preview: generated.status === "ready" ? generated.preview : null,
  };
}

function evaluate(active: ActiveInput, candidate: RoadmapPreview | null) {
  return evaluateRoadmapAdaptation({
    current: active.preview,
    completedTaskKeys: active.completedTaskKeys,
    candidate,
    policyVersion: roadmapAdaptationPolicyV1.version,
  });
}

function signReview(
  ownerId: string,
  active: ActiveInput,
  attemptId: string | null,
  decision: Proposal,
) {
  return createHmac("sha256", getAuthEnv().BETTER_AUTH_SECRET)
    .update(
      JSON.stringify({
        purpose: "saarthi-roadmap-adaptation-review",
        ownerId,
        currentVersionId: active.versionId,
        completedTaskKeys: [...new Set(active.completedTaskKeys)].sort(),
        attemptId,
        decision,
      }),
    )
    .digest("hex");
}

export async function reviewStudentRoadmapAdaptation() {
  const { id: ownerId } = await requireVerifiedStudent();
  const active = await getStudentActiveRoadmap();
  if (!active) {
    return {
      status: "unavailable",
      reason: "no-active-roadmap",
      policyVersion: roadmapAdaptationPolicyV1.version,
    } as const;
  }

  const saved = { ...active, versionId: active.versions[0].id };
  const fresh = await loadFreshCandidate(ownerId);
  if (fresh.attemptId !== (await latestSubmittedAttemptId(getDatabase(), ownerId))) {
    return {
      status: "unavailable",
      reason: "inputs-changed",
      policyVersion: roadmapAdaptationPolicyV1.version,
    } as const;
  }
  const decision = evaluate(saved, fresh.preview);
  if (decision.status !== "propose-revision") return decision;
  return {
    ...decision,
    expectedCurrentVersionId: saved.versionId,
    comparisonToken: signReview(ownerId, saved, fresh.attemptId, decision),
  };
}

export async function applyStudentRoadmapAdaptation(input: unknown) {
  return persistReviewedRoadmapAdaptation(input, async (ownerId, comparisonToken) => {
    const fresh = await loadFreshCandidate(ownerId);
    return async (tx, active) => {
      if (!fresh.preview) return null;
      // The caller holds the student's profile lock, which blocks new attempts. An existing
      // draft must be locked too, because submit takes only the attempt row lock.
      await tx
        .select({ id: assessmentAttempts.id })
        .from(assessmentAttempts)
        .where(
          and(
            eq(assessmentAttempts.userId, ownerId),
            isNull(assessmentAttempts.submittedAt),
          ),
        )
        .for("update");
      if (fresh.attemptId !== (await latestSubmittedAttemptId(tx, ownerId)))
        return null;

      const ratings = await tx
        .select({
          skillSlug: studentSelfReportedSkills.skillSlug,
          confidence: studentSelfReportedSkills.confidence,
        })
        .from(studentSelfReportedSkills)
        .where(eq(studentSelfReportedSkills.userId, ownerId));
      const confidenceBySkill = new Map(
        ratings.map(({ skillSlug, confidence }) => [skillSlug, confidence]),
      );
      if (
        fresh.preview.milestones.some(({ tasks }) =>
          tasks.some(
            ({ skillSlug, evidence }) =>
              confidenceBySkill.get(skillSlug) !== evidence.selfReported?.confidence,
          ),
        )
      )
        return null;

      const decision = evaluate(active, fresh.preview);
      if (decision.status !== "propose-revision") return null;
      const expected = signReview(ownerId, active, fresh.attemptId, decision);
      return timingSafeEqual(
        Buffer.from(expected, "hex"),
        Buffer.from(comparisonToken, "hex"),
      )
        ? decision.candidate
        : null;
    };
  });
}
