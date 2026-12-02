import "server-only";

import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { assessmentAttempts } from "@/server/db/schema/assessment";
import { getAuthEnv } from "@/server/env";
import { readStudentOnboardingInputs } from "@/server/onboarding/store";
import { roadmapPreviewSchema, type RoadmapPreview } from "./contract";
import { getStudentRoadmapPreview } from "./preview";

type Database = ReturnType<typeof getDatabase>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

async function readReviewInputs(tx: Transaction, ownerId: string) {
  const { profile, targetRole, interests, ratings } = await readStudentOnboardingInputs(
    tx,
    ownerId,
  );
  // The planner reads the latest submission with this ordering. The ID distinguishes
  // separate submissions even when their scores and timestamps match.
  const [latest] = await tx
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
  return {
    profile: profile ?? null,
    targetRole: targetRole ?? null,
    interests: interests.sort(),
    ratings: ratings.sort((a, b) => a.skillSlug.localeCompare(b.skillSlug, "en")),
    attemptId: latest?.id ?? null,
  };
}

function signPreview(
  ownerId: string,
  requestId: string,
  inputs: Awaited<ReturnType<typeof readReviewInputs>>,
  preview: RoadmapPreview,
) {
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(preview))
    .digest("hex");
  return createHmac("sha256", getAuthEnv().BETTER_AUTH_SECRET)
    .update(
      JSON.stringify({
        purpose: "saarthi-initial-roadmap-review-v1",
        ownerId,
        requestId,
        fingerprint,
        inputs,
      }),
    )
    .digest("hex");
}

export async function reviewStudentInitialRoadmap() {
  const { id } = await requireVerifiedStudent();
  const db = getDatabase();
  const snapshot = () =>
    db.transaction((tx) => readReviewInputs(tx, id), {
      isolationLevel: "repeatable read",
      accessMode: "read only",
    });
  const before = await snapshot();
  const generated = await getStudentRoadmapPreview();
  if (generated.status !== "ready") return generated;
  const preview = roadmapPreviewSchema.parse(generated.preview);
  const after = await snapshot();
  const ratings = new Map(
    after.ratings.map(({ skillSlug, confidence }) => [skillSlug, confidence]),
  );
  if (
    !after.profile ||
    after.targetRole !== preview.targetRole.slug ||
    !isDeepStrictEqual(before, after) ||
    preview.milestones.some(({ tasks }) =>
      tasks.some(
        ({ skillSlug, evidence }) =>
          ratings.get(skillSlug) !== evidence.selfReported?.confidence,
      ),
    )
  ) {
    return { status: "stale-preview" } as const;
  }
  const requestId = randomUUID();
  return {
    status: "ready",
    preview,
    request: { requestId, previewToken: signPreview(id, requestId, after, preview) },
  } as const;
}

export async function verifyInitialRoadmapReview(
  tx: Transaction,
  ownerId: string,
  requestId: string,
  previewToken: string,
  preview: RoadmapPreview,
) {
  // The caller holds the profile lock, which blocks goal/profile writes and attempt
  // creation. An existing draft also needs a lock because submission locks that row.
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
  const inputs = await readReviewInputs(tx, ownerId);
  const expected = signPreview(ownerId, requestId, inputs, preview);
  return timingSafeEqual(
    Buffer.from(previewToken, "hex"),
    Buffer.from(expected, "hex"),
  );
}
