import "server-only";

import { z } from "zod";
import {
  careerRoleCatalogV1,
  getCareerRoleDefinition,
} from "@/server/career-intelligence/role-catalog";

export const roadmapPlanningVersion = 1;

const nonempty = z.string().trim().min(1);
const position = z.int().positive();
const roleSlug = z.enum(careerRoleCatalogV1.roles.map((role) => role.roleSlug));
const skillSlug = z.enum(
  careerRoleCatalogV1.roles.flatMap((role) =>
    role.skills.map((skill) => skill.skillSlug),
  ),
);
const priority = z.enum(["core", "supporting"]);

const assessmentEvidence = z
  .strictObject({
    source: z.literal("assessment-verified"),
    scope: z.enum(["same-role", "different-role"]),
    assessmentVersion: z.strictObject({ id: nonempty, number: position }),
    sourceRole: nonempty,
    submittedAt: z.iso.datetime(),
    awardedPoints: z.int().nonnegative(),
    maxPoints: position,
    questionCount: position,
  })
  .refine((evidence) => evidence.awardedPoints <= evidence.maxPoints, {
    message: "Awarded points must be within the assessment maximum.",
  });

const task = z.strictObject({
  id: nonempty,
  position,
  skillSlug,
  priority,
  purpose: z.enum(["practice", "gather-evidence", "apply"]),
  status: z.literal("planned"),
  objective: nonempty,
  activity: nonempty,
  completionCriteria: z.array(nonempty).min(1),
  evidence: z.strictObject({
    assessment: assessmentEvidence.nullable(),
    selfReported: z
      .strictObject({
        source: z.literal("self-reported"),
        confidence: z.int().min(1).max(4),
      })
      .nullable(),
    limitation: z
      .enum(["no-assessment-evidence", "single-question", "different-role-diagnostic"])
      .nullable(),
  }),
  explanation: z.strictObject({
    roleRationale: nonempty,
    source: z.strictObject({ title: nonempty, url: z.url({ protocol: /^https$/ }) }),
    evidenceReason: nonempty,
  }),
});

const milestone = z.strictObject({
  id: priority,
  position,
  goal: nonempty,
  tasks: z.array(task).min(1),
});

function expectedEvidenceLimitation(
  assessment: z.infer<typeof assessmentEvidence> | null,
  targetRole: string,
) {
  if (!assessment) return "no-assessment-evidence";
  if (assessment.sourceRole !== targetRole) return "different-role-diagnostic";
  return assessment.questionCount === 1 ? "single-question" : null;
}

export const roadmapPreviewSchema = z
  .strictObject({
    targetRole: z.strictObject({
      slug: roleSlug,
      label: nonempty,
      source: z.literal("saved-career-goal"),
    }),
    planningVersion: z.literal(roadmapPlanningVersion),
    catalogVersion: z.literal(careerRoleCatalogV1.version),
    milestones: z.array(milestone).min(1),
  })
  .refine(
    ({ milestones }) => {
      const tasks = milestones.flatMap((milestone) => milestone.tasks);
      return (
        milestones.every((milestone, index) => milestone.position === index + 1) &&
        new Set(milestones.map(({ id }) => id)).size === milestones.length &&
        milestones[0]?.id === "core" &&
        milestones.every(({ id, tasks }) =>
          tasks.every(({ priority }) => priority === id),
        ) &&
        tasks.every((task, index) => task.position === index + 1) &&
        new Set(tasks.map(({ id }) => id)).size === tasks.length
      );
    },
    {
      message:
        "Milestones and tasks must have unique IDs and contiguous order, with core skills first.",
    },
  )
  .superRefine(({ targetRole, milestones }, ctx) => {
    const role = getCareerRoleDefinition(targetRole.slug);
    if (!role) return;

    if (targetRole.label !== role.label) {
      ctx.addIssue({
        code: "custom",
        path: ["targetRole", "label"],
        message: "The target role label must match the role catalog.",
      });
    }

    const catalogPriorities = new Map(
      role.skills.map(({ skillSlug, priority }) => [skillSlug, priority]),
    );
    for (const [milestoneIndex, milestone] of milestones.entries()) {
      for (const [taskIndex, task] of milestone.tasks.entries()) {
        const path = ["milestones", milestoneIndex, "tasks", taskIndex];
        if (catalogPriorities.get(task.skillSlug) !== task.priority) {
          ctx.addIssue({
            code: "custom",
            path: [...path, "skillSlug"],
            message:
              "The skill and its priority must match the selected role in the catalog.",
          });
        }
        if (task.id !== `${targetRole.slug}:${task.skillSlug}:${task.purpose}`) {
          ctx.addIssue({
            code: "custom",
            path: [...path, "id"],
            message: "The task ID must match its role, skill, and purpose.",
          });
        }

        const { assessment, limitation } = task.evidence;
        if (
          assessment &&
          (assessment.scope === "same-role") !==
            (assessment.sourceRole === targetRole.slug)
        ) {
          ctx.addIssue({
            code: "custom",
            path: [...path, "evidence", "assessment", "scope"],
            message:
              "The assessment scope must match its source role relative to the target role.",
          });
        }
        const expected = expectedEvidenceLimitation(assessment, targetRole.slug);
        if (limitation !== expected) {
          ctx.addIssue({
            code: "custom",
            path: [...path, "evidence", "limitation"],
            message: "The evidence limitation must match the available assessment.",
          });
        }
        if ((task.purpose === "gather-evidence") !== (expected !== null)) {
          ctx.addIssue({
            code: "custom",
            path: [...path, "purpose"],
            message:
              "The task purpose must match whether multi-question same-role evidence is available.",
          });
        }
      }
    }
  });

export type RoadmapPreview = z.infer<typeof roadmapPreviewSchema>;
