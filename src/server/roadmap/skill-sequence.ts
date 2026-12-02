import "server-only";

import { z } from "zod";
import { getCareerRoleDefinition } from "@/server/career-intelligence/role-catalog";
import { roadmapPreviewSchema } from "./contract";
import {
  practiceEffortSchema,
  skillDependencySchema,
  skillSequencePolicyV1,
} from "./skill-sequence-policy";

const roadmapTask =
  roadmapPreviewSchema.shape.milestones.element.shape.tasks.element.shape;
const text = z.string().trim().min(1);
const taskReference = z.strictObject({
  milestoneId: roadmapTask.priority,
  taskKey: roadmapTask.id,
  purpose: roadmapTask.purpose,
  evidence: roadmapTask.evidence,
  completion: z.discriminatedUnion("status", [
    z.strictObject({ status: z.literal("not-saved") }),
    z.strictObject({ status: z.literal("planned") }),
    z.strictObject({
      status: z.literal("completed"),
      source: z.literal("saved-task-completion"),
    }),
  ]),
});

export const skillDevelopmentSequenceSchema = z
  .strictObject({
    sequenceVersion: z.literal(skillSequencePolicyV1.sequenceVersion),
    planningVersion: z.literal(skillSequencePolicyV1.planningVersion),
    catalogVersion: z.literal(skillSequencePolicyV1.catalogVersion),
    role: roadmapPreviewSchema.shape.targetRole.pick({ slug: true, label: true }),
    roadmapSource: z.enum(["preview", "saved-version"]),
    stages: z
      .array(
        z.strictObject({
          position: roadmapTask.position,
          skillSlugs: z.array(roadmapTask.skillSlug).min(1),
        }),
      )
      .min(1),
    skills: z
      .array(
        z.strictObject({
          skillSlug: roadmapTask.skillSlug,
          priority: roadmapTask.priority,
          explanation: text,
          taskReferences: z.array(taskReference).min(1),
          effort: practiceEffortSchema.nullable(),
        }),
      )
      .min(1),
    dependencies: z.array(
      z.strictObject({
        edge: skillDependencySchema,
        predecessorInSequence: z.boolean(),
      }),
    ),
  })
  .superRefine((sequence, ctx) => {
    const role = getCareerRoleDefinition(sequence.role.slug);
    if (!role) return;
    if (role.label !== sequence.role.label) {
      ctx.addIssue({
        code: "custom",
        path: ["role", "label"],
        message: "Use the catalog role label.",
      });
    }

    const priorities = new Map<string, "core" | "supporting">(
      role.skills.map(({ skillSlug, priority }) => [skillSlug, priority]),
    );
    const skillIds = new Set(sequence.skills.map(({ skillSlug }) => skillSlug));
    const stageBySkill = new Map<string, number>();
    for (const [index, stage] of sequence.stages.entries()) {
      if (
        stage.position !== index + 1 ||
        stage.skillSlugs.some(
          (slug) => !skillIds.has(slug) || stageBySkill.has(slug),
        ) ||
        new Set(stage.skillSlugs).size !== stage.skillSlugs.length
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["stages", index],
          message:
            "Stages must be contiguous and each sequence skill can appear only once.",
        });
      }
      for (const slug of stage.skillSlugs) stageBySkill.set(slug, stage.position);
    }
    const taskKeys = new Set<string>();
    for (const [index, skill] of sequence.skills.entries()) {
      const path = ["skills", index];
      if (
        priorities.get(skill.skillSlug) !== skill.priority ||
        !stageBySkill.has(skill.skillSlug)
      ) {
        ctx.addIssue({
          code: "custom",
          path,
          message: "Each skill must have a stage and match its role catalog priority.",
        });
      }
      if (
        skill.effort &&
        skillSequencePolicyV1.effortBySkill[skill.skillSlug] === null
      ) {
        ctx.addIssue({
          code: "custom",
          path: [...path, "effort"],
          message:
            "Use null when the sequence policy has no reviewed estimate for this skill.",
        });
      }
      for (const [taskIndex, task] of skill.taskReferences.entries()) {
        const taskPath = [...path, "taskReferences", taskIndex];
        if (
          task.milestoneId !== skill.priority ||
          task.taskKey !== `${role.roleSlug}:${skill.skillSlug}:${task.purpose}` ||
          taskKeys.has(task.taskKey)
        ) {
          ctx.addIssue({
            code: "custom",
            path: taskPath,
            message:
              "Task references must be unique and match the role, skill, purpose and milestone.",
          });
        }
        taskKeys.add(task.taskKey);
        if (
          (sequence.roadmapSource === "preview") !==
          (task.completion.status === "not-saved")
        ) {
          ctx.addIssue({
            code: "custom",
            path: [...taskPath, "completion"],
            message: "Only a saved version can have saved task progress.",
          });
        }
      }
    }
    if (skillIds.size !== sequence.skills.length) {
      ctx.addIssue({
        code: "custom",
        path: ["skills"],
        message: "Each skill must have one sequence entry.",
      });
    }

    const approved: readonly z.infer<typeof skillDependencySchema>[] =
      skillSequencePolicyV1.dependenciesByRole[role.roleSlug];
    const expected = new Map(
      approved
        .filter(({ toSkillSlug }) => skillIds.has(toSkillSlug))
        .map((edge) => [`${edge.fromSkillSlug}:${edge.toSkillSlug}`, edge]),
    );
    for (const [
      index,
      { edge, predecessorInSequence },
    ] of sequence.dependencies.entries()) {
      const key = `${edge.fromSkillSlug}:${edge.toSkillSlug}`;
      const policy = expected.get(key);
      const from = stageBySkill.get(edge.fromSkillSlug);
      const to = stageBySkill.get(edge.toSkillSlug);
      if (
        policy?.kind !== edge.kind ||
        policy.rationale !== edge.rationale ||
        (policy.kind === "activity-prerequisite" &&
          edge.kind === "activity-prerequisite" &&
          policy.activityReference !== edge.activityReference) ||
        predecessorInSequence !== (from !== undefined) ||
        to === undefined ||
        (from !== undefined && from >= to)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["dependencies", index],
          message:
            "Use a unique role-policy dependency with the predecessor staged earlier or explicitly absent.",
        });
      }
      expected.delete(key);
    }
    if (expected.size) {
      ctx.addIssue({
        code: "custom",
        path: ["dependencies"],
        message: "Include the policy dependencies for each sequenced target skill.",
      });
    }
  });

export type SkillDevelopmentSequence = z.infer<typeof skillDevelopmentSequenceSchema>;
