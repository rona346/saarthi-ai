import "server-only";

import { asc, eq, inArray, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { OnboardingStep } from "@/features/onboarding/choices";
import type { OnboardingSubmission } from "@/features/onboarding/validation";
import {
  careerRoles,
  skills,
  studentCareerGoals,
  studentCareerInterests,
  studentProfiles,
  studentSelfReportedSkills,
} from "@/server/db/schema/student";

type Database<TSchema extends Record<string, unknown>> = PgDatabase<
  PgQueryResultHKT,
  TSchema
>;
type SaveResult = { ok: true } | { ok: false; error: string };

export async function readOnboardingProgress<TSchema extends Record<string, unknown>>(
  db: Database<TSchema>,
  userId: string,
): Promise<0 | OnboardingStep> {
  const [profile] = await db
    .select({ completedStep: studentProfiles.completedStep })
    .from(studentProfiles)
    .where(eq(studentProfiles.userId, userId));
  return profile?.completedStep ?? 0;
}

/** Reads the student's saved inputs and can share a caller's transaction. */
export async function readStudentOnboardingInputs<
  TSchema extends Record<string, unknown>,
>(db: Database<TSchema>, userId: string) {
  const [profile] = await db
    .select({
      educationLevel: studentProfiles.educationLevel,
      program: studentProfiles.program,
      academicStatus: studentProfiles.academicStatus,
      completedStep: studentProfiles.completedStep,
      skillsSkipped: studentProfiles.skillsSkipped,
    })
    .from(studentProfiles)
    .where(eq(studentProfiles.userId, userId));
  const [goal] = await db
    .select({ roleSlug: studentCareerGoals.roleSlug })
    .from(studentCareerGoals)
    .where(eq(studentCareerGoals.userId, userId));
  const interests = await db
    .select({ roleSlug: studentCareerInterests.roleSlug })
    .from(studentCareerInterests)
    .where(eq(studentCareerInterests.userId, userId));
  const ratings = await db
    .select({
      skillSlug: studentSelfReportedSkills.skillSlug,
      confidence: studentSelfReportedSkills.confidence,
    })
    .from(studentSelfReportedSkills)
    .where(eq(studentSelfReportedSkills.userId, userId));
  return {
    profile,
    targetRole: goal?.roleSlug,
    interests: interests.map(({ roleSlug }) => roleSlug),
    ratings,
  };
}

export async function loadStudentOnboarding<TSchema extends Record<string, unknown>>(
  db: Database<TSchema>,
  userId: string,
) {
  return db.transaction(
    async (tx) => {
      const inputs = await readStudentOnboardingInputs(tx, userId);
      const roles = await tx.select().from(careerRoles).orderBy(asc(careerRoles.label));
      const skillOptions = await tx.select().from(skills).orderBy(asc(skills.label));
      return {
        ...inputs,
        roles,
        skills: skillOptions,
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export type StudentOnboarding = Awaited<ReturnType<typeof loadStudentOnboarding>>;

export async function saveStudentOnboarding<TSchema extends Record<string, unknown>>(
  db: Database<TSchema>,
  userId: string,
  input: OnboardingSubmission,
): Promise<SaveResult> {
  if (input.step === "1") {
    const fields = {
      educationLevel: input.educationLevel,
      program: input.program,
      academicStatus: input.academicStatus,
      updatedAt: new Date(),
    };
    await db
      .insert(studentProfiles)
      .values({ userId, ...fields })
      .onConflictDoUpdate({ target: studentProfiles.userId, set: fields });
    return { ok: true };
  }

  return db.transaction(async (tx) => {
    const [profile] = await tx
      .select({ step: studentProfiles.completedStep })
      .from(studentProfiles)
      .where(eq(studentProfiles.userId, userId))
      .for("update");
    if (!profile || (input.step === "3" && profile.step < 2)) {
      return { ok: false, error: "Complete the earlier steps before continuing." };
    }

    const updatedAt = new Date();
    if (input.step === "2") {
      const selected = [...new Set([input.targetRole, ...input.interests])];
      const matchingRoles = await tx
        .select({ slug: careerRoles.slug })
        .from(careerRoles)
        .where(inArray(careerRoles.slug, selected));
      if (matchingRoles.length !== selected.length) {
        return { ok: false, error: "Choose roles from the available options." };
      }
      await tx
        .insert(studentCareerGoals)
        .values({ userId, roleSlug: input.targetRole })
        .onConflictDoUpdate({
          target: studentCareerGoals.userId,
          set: { roleSlug: input.targetRole },
        });
      await tx
        .delete(studentCareerInterests)
        .where(eq(studentCareerInterests.userId, userId));
      if (input.interests.length > 0) {
        await tx
          .insert(studentCareerInterests)
          .values(input.interests.map((roleSlug) => ({ userId, roleSlug })));
      }
      await tx
        .update(studentProfiles)
        .set({ completedStep: profile.step === 3 ? 3 : 2, updatedAt })
        .where(eq(studentProfiles.userId, userId));
      return { ok: true };
    }

    const [goal] = await tx
      .select({ userId: studentCareerGoals.userId })
      .from(studentCareerGoals)
      .where(eq(studentCareerGoals.userId, userId));
    if (!goal)
      return { ok: false, error: "Choose your target role before continuing." };
    const selection = input.selection;
    if (selection.mode === "rate") {
      const matchingSkills = await tx
        .select({ slug: skills.slug })
        .from(skills)
        .where(
          inArray(
            skills.slug,
            selection.ratings.map((item) => item.skillSlug),
          ),
        );
      if (matchingSkills.length !== selection.ratings.length) {
        return { ok: false, error: "Choose skills from the available options." };
      }
    }
    await tx
      .delete(studentSelfReportedSkills)
      .where(eq(studentSelfReportedSkills.userId, userId));
    if (selection.mode === "rate") {
      await tx
        .insert(studentSelfReportedSkills)
        .values(selection.ratings.map((item) => ({ userId, ...item })));
    }
    await tx
      .update(studentProfiles)
      .set({
        completedStep: 3,
        skillsSkipped: selection.mode === "skip",
        updatedAt,
        completedAt: sql`coalesce(${studentProfiles.completedAt}, ${updatedAt.toISOString()}::timestamptz)`,
      })
      .where(eq(studentProfiles.userId, userId));
    return { ok: true };
  });
}
