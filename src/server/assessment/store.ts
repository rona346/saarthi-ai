import "server-only";

import { and, asc, desc, eq, isNotNull, isNull, lt, max } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { AnswerSet } from "@/features/assessment/model";
import {
  assessmentAttempts,
  assessmentResponses,
  assessmentSkillEvidence,
  assessmentVersions,
} from "@/server/db/schema/assessment";
import {
  skills,
  studentCareerGoals,
  studentProfiles,
  studentSelfReportedSkills,
} from "@/server/db/schema/student";
import {
  bankFingerprint,
  frontendDiagnostic,
  getBank,
  getBankAsync,
  publicQuestions,
} from "./bank";
import { attemptIdSchema, gradeAssessment, readAnswers } from "./evaluation";

type Database<S extends Record<string, unknown>> = PgDatabase<PgQueryResultHKT, S>;
export const attemptLimit = 3;

async function bankFor(version: { id: string; fingerprint: string }) {
  const bank = process.env.SAARTHI_FRONTEND_BANK_BLOB_PATH
    ? await getBankAsync(version.id)
    : getBank(version.id);
  if (!bank || bankFingerprint(bank) !== version.fingerprint) {
    throw new Error("The stored diagnostic version does not match its question bank.");
  }
  return bank;
}

export async function assessmentHome<S extends Record<string, unknown>>(
  db: Database<S>,
  userId: string,
) {
  const [profile] = await db
    .select({
      step: studentProfiles.completedStep,
      skillsSkipped: studentProfiles.skillsSkipped,
      target: studentCareerGoals.roleSlug,
    })
    .from(studentProfiles)
    .leftJoin(studentCareerGoals, eq(studentCareerGoals.userId, studentProfiles.userId))
    .where(eq(studentProfiles.userId, userId));
  const history = await db
    .select({
      id: assessmentAttempts.id,
      version: assessmentVersions.version,
      versionId: assessmentAttempts.versionId,
      attemptNumber: assessmentAttempts.attemptNumber,
      startedAt: assessmentAttempts.startedAt,
      submittedAt: assessmentAttempts.submittedAt,
      totalPoints: assessmentAttempts.totalPoints,
      maxPoints: assessmentAttempts.maxPoints,
    })
    .from(assessmentAttempts)
    .innerJoin(
      assessmentVersions,
      eq(assessmentAttempts.versionId, assessmentVersions.id),
    )
    .where(eq(assessmentAttempts.userId, userId))
    .orderBy(
      desc(assessmentAttempts.startedAt),
      desc(assessmentAttempts.attemptNumber),
    );
  const active = history.find((attempt) => attempt.submittedAt === null);
  const used = history.filter(
    (attempt) => attempt.versionId === frontendDiagnostic.id,
  ).length;
  return {
    history,
    active,
    used,
    complete: profile?.step === 3,
    onboardingStarted: !!profile,
    skillsSkipped: profile?.skillsSkipped === true,
    eligible: profile?.target === frontendDiagnostic.role,
  };
}

function readEvidence<S extends Record<string, unknown>>(
  db: Database<S>,
  userId: string,
  attemptId: string,
) {
  return db
    .select({
      skillSlug: assessmentSkillEvidence.skillSlug,
      skill: skills.label,
      awardedPoints: assessmentSkillEvidence.awardedPoints,
      maxPoints: assessmentSkillEvidence.maxPoints,
      questionCount: assessmentSkillEvidence.questionCount,
    })
    .from(assessmentSkillEvidence)
    .innerJoin(
      assessmentAttempts,
      eq(assessmentSkillEvidence.attemptId, assessmentAttempts.id),
    )
    .innerJoin(skills, eq(assessmentSkillEvidence.skillSlug, skills.slug))
    .where(
      and(attemptOwner(userId, attemptId), isNotNull(assessmentAttempts.submittedAt)),
    )
    .orderBy(asc(skills.label));
}

export async function readLatestSubmittedAssessmentEvidence<
  S extends Record<string, unknown>,
>(db: Database<S>, userId: string) {
  const [attempt] = await db
    .select({
      id: assessmentAttempts.id,
      submittedAt: assessmentAttempts.submittedAt,
      versionId: assessmentVersions.id,
      version: assessmentVersions.version,
      roleSlug: assessmentVersions.roleSlug,
    })
    .from(assessmentAttempts)
    .innerJoin(
      assessmentVersions,
      eq(assessmentAttempts.versionId, assessmentVersions.id),
    )
    .where(
      and(
        eq(assessmentAttempts.userId, userId),
        isNotNull(assessmentAttempts.submittedAt),
      ),
    )
    .orderBy(
      desc(assessmentAttempts.submittedAt),
      desc(assessmentAttempts.attemptNumber),
      desc(assessmentAttempts.id),
    )
    .limit(1);
  if (!attempt?.submittedAt) return null;

  return {
    versionId: attempt.versionId,
    version: attempt.version,
    roleSlug: attempt.roleSlug,
    submittedAt: attempt.submittedAt.toISOString(),
    skills: await readEvidence(db, userId, attempt.id),
  };
}

export async function loadAssessmentOverview<S extends Record<string, unknown>>(
  db: Database<S>,
  userId: string,
) {
  return db.transaction(
    async (tx) => {
      const home = await assessmentHome(tx, userId);
      const latest = home.history.find((attempt) => attempt.submittedAt !== null);
      const evidence = latest ? await readEvidence(tx, userId, latest.id) : [];
      const selfReported = await tx
        .select({
          skillSlug: skills.slug,
          skill: skills.label,
          confidence: studentSelfReportedSkills.confidence,
        })
        .from(studentSelfReportedSkills)
        .innerJoin(skills, eq(studentSelfReportedSkills.skillSlug, skills.slug))
        .where(eq(studentSelfReportedSkills.userId, userId))
        .orderBy(asc(skills.label));
      return { ...home, latest, evidence, selfReported };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export async function startAssessment<S extends Record<string, unknown>>(
  db: Database<S>,
  userId: string,
) {
  return db.transaction(async (tx) => {
    const [profile] = await tx
      .select({ step: studentProfiles.completedStep })
      .from(studentProfiles)
      .where(eq(studentProfiles.userId, userId))
      .for("update");
    if (profile?.step !== 3)
      return {
        ok: false,
        error: "Complete onboarding before starting the diagnostic.",
      } as const;
    const [active] = await tx
      .select({ id: assessmentAttempts.id, version: assessmentVersions })
      .from(assessmentAttempts)
      .innerJoin(
        assessmentVersions,
        eq(assessmentAttempts.versionId, assessmentVersions.id),
      )
      .where(
        and(
          eq(assessmentAttempts.userId, userId),
          isNull(assessmentAttempts.submittedAt),
        ),
      );
    if (active) {
      await bankFor(active.version);
      return { ok: true, id: active.id } as const;
    }

    const [goal] = await tx
      .select({ roleSlug: studentCareerGoals.roleSlug })
      .from(studentCareerGoals)
      .where(eq(studentCareerGoals.userId, userId));
    if (goal?.roleSlug !== frontendDiagnostic.role) {
      return {
        ok: false,
        error:
          "A diagnostic is currently available for the Frontend Developer target role.",
      } as const;
    }
    const [version] = await tx
      .select()
      .from(assessmentVersions)
      .where(eq(assessmentVersions.id, frontendDiagnostic.id));
    if (!version)
      return {
        ok: false,
        error: "The diagnostic is temporarily unavailable.",
      } as const;
    await bankFor(version);

    const [{ last }] = await tx
      .select({ last: max(assessmentAttempts.attemptNumber) })
      .from(assessmentAttempts)
      .where(
        and(
          eq(assessmentAttempts.userId, userId),
          eq(assessmentAttempts.versionId, version.id),
        ),
      );
    const attemptNumber = (last ?? 0) + 1;
    if (attemptNumber > attemptLimit)
      return {
        ok: false,
        error: "You’ve used all three attempts for this diagnostic version.",
      } as const;
    const [created] = await tx
      .insert(assessmentAttempts)
      .values({ userId, versionId: version.id, attemptNumber })
      .returning({ id: assessmentAttempts.id });
    return { ok: true, id: created.id } as const;
  });
}

const attemptOwner = (userId: string, id: string) =>
  and(eq(assessmentAttempts.userId, userId), eq(assessmentAttempts.id, id));

export async function ownedAssessment<S extends Record<string, unknown>>(
  db: Database<S>,
  userId: string,
  id: string,
  view: "draft" | "results",
) {
  if (!attemptIdSchema.safeParse(id).success) return null;
  return db.transaction(
    async (tx) => {
      const [owned] = await tx
        .select({ attempt: assessmentAttempts, version: assessmentVersions })
        .from(assessmentAttempts)
        .innerJoin(
          assessmentVersions,
          eq(assessmentAttempts.versionId, assessmentVersions.id),
        )
        .where(attemptOwner(userId, id));
      if (!owned) return null;
      const { attempt, version } = owned;
      if (view === "draft" && attempt.submittedAt)
        return { state: "submitted" } as const;
      if (view === "results" && !attempt.submittedAt)
        return { state: "draft" } as const;

      const bank = await bankFor(version);
      const summary = {
        id: attempt.id,
        version: version.version,
        attemptNumber: attempt.attemptNumber,
        title: bank.title,
      };
      if (view === "draft") {
        const rows = await tx
          .select({
            questionId: assessmentResponses.questionId,
            answers: assessmentResponses.answers,
          })
          .from(assessmentResponses)
          .where(eq(assessmentResponses.attemptId, id));
        const answers: AnswerSet = Object.fromEntries(
          rows.map(({ questionId, answers }) => [questionId, answers]),
        );
        return {
          state: "form",
          ...summary,
          answers,
          questions: publicQuestions(bank),
        } as const;
      }

      const responses = await tx
        .select({
          questionId: assessmentResponses.questionId,
          feedback: assessmentResponses.feedback,
        })
        .from(assessmentResponses)
        .where(eq(assessmentResponses.attemptId, id));
      const evidence = await readEvidence(tx, userId, id);
      const [previous] = await tx
        .select({
          id: assessmentAttempts.id,
          attemptNumber: assessmentAttempts.attemptNumber,
          totalPoints: assessmentAttempts.totalPoints,
          maxPoints: assessmentAttempts.maxPoints,
        })
        .from(assessmentAttempts)
        .where(
          and(
            eq(assessmentAttempts.userId, userId),
            eq(assessmentAttempts.versionId, version.id),
            lt(assessmentAttempts.attemptNumber, attempt.attemptNumber),
            isNotNull(assessmentAttempts.submittedAt),
          ),
        )
        .orderBy(desc(assessmentAttempts.attemptNumber))
        .limit(1);
      const feedbackByQuestion = new Map(
        responses.map((row) => [row.questionId, row.feedback]),
      );
      return {
        state: "results",
        ...summary,
        evidence,
        totalPoints: attempt.totalPoints!,
        maxPoints: attempt.maxPoints!,
        submittedAt: attempt.submittedAt!,
        previous,
        questions: bank.questions.map(({ id, title, skill }) => ({
          id,
          title,
          skillSlug: skill,
          feedback: (feedbackByQuestion.get(id) ?? []).map(
            ({ label, answer, awarded, maximum }) => ({
              label,
              answer,
              awarded,
              maximum,
            }),
          ),
        })),
      } as const;
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export async function saveAssessment<S extends Record<string, unknown>>(
  db: Database<S>,
  userId: string,
  id: string,
  form: FormData,
  submit: boolean,
) {
  if (!attemptIdSchema.safeParse(id).success)
    return { ok: false, error: "Assessment attempt not found." } as const;
  return db.transaction(async (tx) => {
    const [attempt] = await tx
      .select()
      .from(assessmentAttempts)
      .where(attemptOwner(userId, id))
      .for("update");
    if (!attempt) return { ok: false, error: "Assessment attempt not found." } as const;
    if (attempt.submittedAt) {
      return submit
        ? ({ ok: true, submitted: true } as const)
        : ({ ok: false, error: "This attempt is already submitted." } as const);
    }
    const [version] = await tx
      .select()
      .from(assessmentVersions)
      .where(eq(assessmentVersions.id, attempt.versionId));
    if (!version) throw new Error("Missing diagnostic version.");
    const bank = await bankFor(version);
    const parsed = readAnswers(bank, form, submit);
    if (!parsed.ok) return parsed;

    await tx.delete(assessmentResponses).where(eq(assessmentResponses.attemptId, id));
    const now = new Date();
    if (submit) {
      const grade = gradeAssessment(bank, parsed.answers);
      await tx.insert(assessmentResponses).values(
        grade.responses.map((row) => ({
          ...row,
          attemptId: id,
          versionId: version.id,
        })),
      );
      await tx
        .insert(assessmentSkillEvidence)
        .values(grade.evidence.map((row) => ({ ...row, attemptId: id })));
      await tx
        .update(assessmentAttempts)
        .set({
          updatedAt: now,
          submittedAt: now,
          totalPoints: grade.totalPoints,
          maxPoints: grade.maxPoints,
        })
        .where(attemptOwner(userId, id));
    } else {
      const draft = Object.entries(parsed.answers).map(([questionId, answers]) => ({
        attemptId: id,
        versionId: version.id,
        questionId,
        answers,
      }));
      if (draft.length) await tx.insert(assessmentResponses).values(draft);
      await tx
        .update(assessmentAttempts)
        .set({ updatedAt: now })
        .where(attemptOwner(userId, id));
    }
    return { ok: true, submitted: submit } as const;
  });
}
