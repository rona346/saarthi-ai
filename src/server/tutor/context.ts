import "server-only";

import { eq, inArray } from "drizzle-orm";
import { ZodError } from "zod";
import { getVerifiedStudent } from "@/server/auth/session";
import { getCareerRoleDefinition } from "@/server/career-intelligence/role-catalog";
import { getDatabase } from "@/server/db/client";
import { skills, studentCareerGoals } from "@/server/db/schema/student";
import { getStudentActiveRoadmap } from "@/server/roadmap/persistence";
import {
  tutorError,
  tutorTargetSchema,
  tutorTeachingContextSchema,
  type TutorGuidance,
  type TutorRequest,
  type TutorTeachingContext,
} from "./contract";

type TutorContextSuccess = {
  ok: true;
  context: TutorTeachingContext;
  guidance?: TutorGuidance;
};
type TutorContextFailure = {
  ok: false;
  error: ReturnType<typeof tutorError>;
  guidance?: TutorGuidance;
};
type TutorContextResult = TutorContextSuccess | TutorContextFailure;
type BoundTutorContext =
  (TutorContextSuccess & { ownerId: string; goalSlug: string }) | TutorContextFailure;

const createRoadmap = {
  kind: "create-roadmap",
  href: "/dashboard/roadmap?preview=first",
} as const satisfies TutorGuidance;
const chooseCareerGoal = {
  kind: "choose-career-goal",
  href: "/onboarding?step=2",
} as const satisfies TutorGuidance;

function unavailable(
  code:
    | "unauthenticated"
    | "invalid-input"
    | "context-unavailable"
    | "stale-context"
    | "unsupported-skill",
  guidance?: TutorGuidance,
): TutorContextFailure {
  return { ok: false, error: tutorError(code), ...(guidance && { guidance }) };
}

async function readLearningContext(ownerId: string) {
  const [[goal], active] = await Promise.all([
    getDatabase()
      .select({ roleSlug: studentCareerGoals.roleSlug })
      .from(studentCareerGoals)
      .where(eq(studentCareerGoals.userId, ownerId)),
    getStudentActiveRoadmap().catch((error: unknown) => {
      if (error instanceof ZodError) return "invalid" as const;
      throw error;
    }),
  ]);
  const targetRole = goal?.roleSlug;
  const role = targetRole ? getCareerRoleDefinition(targetRole) : undefined;
  // The independent reads must agree before using any saved roadmap tasks.
  if (active === "invalid" || (active && active.preview.targetRole.slug !== targetRole))
    return unavailable("stale-context", role ? undefined : chooseCareerGoal);
  if (!role) return unavailable("context-unavailable", chooseCareerGoal);
  return {
    ok: true,
    role,
    tasks: active?.preview.milestones.flatMap(({ tasks }) => tasks) ?? [],
    versionId: active?.versions[0].id,
    guidance: active ? undefined : createRoadmap,
  } as const;
}

type LearningContext = Extract<
  Awaited<ReturnType<typeof readLearningContext>>,
  { ok: true }
>;
type Skill = LearningContext["role"]["skills"][number];
type Task = LearningContext["tasks"][number];

function teachingContext(
  skill: Skill,
  skillLabel: string,
  task?: Task,
  versionId?: string,
) {
  const fields = { skillSlug: skill.skillSlug, skillLabel };
  const parsed = tutorTeachingContextSchema.safeParse(
    task && versionId
      ? {
          ...fields,
          basis: "saved-roadmap-task",
          objective: task.objective,
          task: { kind: "roadmap-task", versionId, taskKey: task.id },
        }
      : {
          ...fields,
          basis: "saved-goal-skill",
          objective: `Study ${skillLabel} for your saved career goal. ${skill.rationale}`,
        },
  );
  return parsed.success ? parsed.data : null;
}

export async function resolveBoundTutorContext(
  input: unknown,
): Promise<BoundTutorContext> {
  const student = await getVerifiedStudent();
  if (!student) return unavailable("unauthenticated");
  const parsed = tutorTargetSchema.safeParse(input);
  if (!parsed.success) return unavailable("invalid-input");
  const target = parsed.data;
  const source = await readLearningContext(student.id);
  if (!source.ok) return source;
  const { role, tasks, versionId, guidance } = source;

  const task =
    target.kind === "roadmap-task"
      ? versionId === target.versionId
        ? tasks.find(({ id }) => id === target.taskKey)
        : undefined
      : tasks.find(({ skillSlug }) => skillSlug === target.skillSlug);
  if (target.kind === "roadmap-task" && !task)
    return unavailable("stale-context", guidance);

  const slug = target.kind === "skill" ? target.skillSlug : task?.skillSlug;
  const skill = role.skills.find(({ skillSlug }) => skillSlug === slug);
  if (!skill) return unavailable("unsupported-skill", guidance);

  const [catalogSkill] = await getDatabase()
    .select({ label: skills.label })
    .from(skills)
    .where(eq(skills.slug, skill.skillSlug));
  if (!catalogSkill) return unavailable("unsupported-skill", guidance);

  const context = teachingContext(skill, catalogSkill.label, task, versionId);
  if (!context) return unavailable("context-unavailable", guidance);
  return {
    ok: true,
    context,
    ownerId: student.id,
    goalSlug: role.roleSlug,
    ...(guidance && { guidance }),
  };
}

export async function resolveTutorContext(input: unknown): Promise<TutorContextResult> {
  const result = await resolveBoundTutorContext(input);
  if (!result.ok) return result;
  return {
    ok: true,
    context: result.context,
    ...(result.guidance && { guidance: result.guidance }),
  };
}

export type TutorWorkspaceChoice = {
  target: Extract<TutorRequest, { operation: "explain" }>["target"];
  context: TutorTeachingContext;
};

export async function loadTutorWorkspace() {
  const student = await getVerifiedStudent();
  if (!student) return unavailable("unauthenticated");
  const source = await readLearningContext(student.id);
  if (!source.ok) return source;
  const { role, tasks, versionId, guidance } = source;
  const catalog = await getDatabase()
    .select({ slug: skills.slug, label: skills.label })
    .from(skills)
    .where(
      inArray(
        skills.slug,
        role.skills.map(({ skillSlug }) => skillSlug),
      ),
    );
  const labels = new Map(catalog.map(({ slug, label }) => [slug, label]));
  const choices: TutorWorkspaceChoice[] = [];

  for (const skill of role.skills) {
    const label = labels.get(skill.skillSlug);
    if (!label) continue;
    const task = tasks.find(({ skillSlug }) => skillSlug === skill.skillSlug);
    const context = teachingContext(skill, label, task, versionId);
    if (context)
      choices.push({ target: { kind: "skill", skillSlug: skill.skillSlug }, context });
  }
  for (const task of tasks) {
    const skill = role.skills.find(({ skillSlug }) => skillSlug === task.skillSlug);
    const label = labels.get(task.skillSlug);
    if (!skill || !label || !versionId) continue;
    const context = teachingContext(skill, label, task, versionId);
    if (context?.basis === "saved-roadmap-task")
      choices.push({ target: context.task, context });
  }
  if (!choices.length) return unavailable("context-unavailable", guidance);
  return { ok: true, choices, ...(guidance && { guidance }) } as const;
}
