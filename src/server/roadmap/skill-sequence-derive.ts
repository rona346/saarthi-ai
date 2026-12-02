import "server-only";

import { getCareerRoleDefinition } from "@/server/career-intelligence/role-catalog";
import { roadmapPreviewSchema } from "./contract";
import {
  skillDevelopmentSequenceSchema,
  type SkillDevelopmentSequence,
} from "./skill-sequence";
import { skillDependencySchema, skillSequencePolicyV1 } from "./skill-sequence-policy";

type SequenceSkill = SkillDevelopmentSequence["skills"][number];
type SkillSlug = SequenceSkill["skillSlug"];
type Dependency = SkillDevelopmentSequence["dependencies"][number]["edge"];
type SequenceResult =
  | { status: "ready"; sequence: SkillDevelopmentSequence }
  | {
      status: "unavailable";
      reason: "unsupported-version" | "invalid-roadmap" | "invalid-policy";
    };

function layers<Skill extends { skillSlug: SkillSlug }>(
  orderedSkills: readonly Skill[],
  edges: readonly Dependency[],
): Skill[][] | null {
  const included = new Set(orderedSkills.map(({ skillSlug }) => skillSlug));
  const predecessors = new Map<SkillSlug, SkillSlug[]>();
  for (const { fromSkillSlug, toSkillSlug } of edges) {
    if (!included.has(fromSkillSlug) || !included.has(toSkillSlug)) continue;
    const previous = predecessors.get(toSkillSlug) ?? [];
    previous.push(fromSkillSlug);
    predecessors.set(toSkillSlug, previous);
  }

  const staged = new Set<SkillSlug>();
  const result: Skill[][] = [];
  while (staged.size < included.size) {
    const next = orderedSkills.filter(
      ({ skillSlug }) =>
        !staged.has(skillSlug) &&
        (predecessors.get(skillSlug) ?? []).every((predecessor) =>
          staged.has(predecessor),
        ),
    );
    if (next.length === 0) return null;
    result.push(next);
    for (const { skillSlug } of next) staged.add(skillSlug);
  }
  return result;
}

function hasUnsupportedVersion(input: unknown) {
  if (
    !input ||
    typeof input !== "object" ||
    !("planningVersion" in input) ||
    !("catalogVersion" in input)
  )
    return false;
  const { planningVersion, catalogVersion } = input;
  return (
    typeof planningVersion === "number" &&
    Number.isSafeInteger(planningVersion) &&
    planningVersion > 0 &&
    typeof catalogVersion === "number" &&
    Number.isSafeInteger(catalogVersion) &&
    catalogVersion > 0 &&
    (planningVersion !== skillSequencePolicyV1.planningVersion ||
      catalogVersion !== skillSequencePolicyV1.catalogVersion)
  );
}

export function deriveSkillDevelopmentSequence(input: unknown): SequenceResult {
  const parsed = roadmapPreviewSchema.safeParse(input);
  if (hasUnsupportedVersion(input))
    return { status: "unavailable", reason: "unsupported-version" };
  if (!parsed.success) return { status: "unavailable", reason: "invalid-roadmap" };

  const { targetRole, milestones, planningVersion, catalogVersion } = parsed.data;
  const role = getCareerRoleDefinition(targetRole.slug);
  if (!role) return { status: "unavailable", reason: "invalid-roadmap" };

  const approved = skillDependencySchema
    .array()
    .safeParse(skillSequencePolicyV1.dependenciesByRole[role.roleSlug]);
  if (!approved.success) return { status: "unavailable", reason: "invalid-policy" };
  const edges = approved.data;
  const roleSkills = new Set<SkillSlug>(role.skills.map(({ skillSlug }) => skillSlug));
  const distinctEdges = new Set(
    edges.map(({ fromSkillSlug, toSkillSlug }) => `${fromSkillSlug}:${toSkillSlug}`),
  );
  // Check the full role graph, including skills that a partial roadmap omits.
  if (
    distinctEdges.size !== edges.length ||
    edges.some(
      ({ fromSkillSlug, toSkillSlug }) =>
        fromSkillSlug === toSkillSlug ||
        !roleSkills.has(fromSkillSlug) ||
        !roleSkills.has(toSkillSlug),
    ) ||
    !layers<{ skillSlug: SkillSlug }>(role.skills, edges)
  ) {
    return { status: "unavailable", reason: "invalid-policy" };
  }

  const groups = new Map<SkillSlug, { firstPosition: number; skill: SequenceSkill }>();
  for (const milestone of milestones) {
    for (const task of milestone.tasks) {
      const reference: SequenceSkill["taskReferences"][number] = {
        milestoneId: milestone.id,
        taskKey: task.id,
        purpose: task.purpose,
        evidence: task.evidence,
        completion: { status: "not-saved" },
      };
      const group = groups.get(task.skillSlug);
      if (group) {
        group.skill.taskReferences.push(reference);
      } else {
        groups.set(task.skillSlug, {
          firstPosition: task.position,
          skill: {
            skillSlug: task.skillSlug,
            priority: task.priority,
            explanation: task.explanation.roleRationale,
            taskReferences: [reference],
            effort: null,
          },
        });
      }
    }
  }
  const ordered = role.skills
    .flatMap(({ skillSlug }, catalogIndex) => {
      const group = groups.get(skillSlug);
      return group ? [{ ...group, catalogIndex }] : [];
    })
    .sort(
      (a, b) =>
        Number(a.skill.priority === "supporting") -
          Number(b.skill.priority === "supporting") ||
        a.firstPosition - b.firstPosition ||
        a.catalogIndex - b.catalogIndex,
    )
    .map(({ skill }) => ({
      ...skill,
      // Policy ranges cover one practice activity. Multiple tasks have no reviewed combined estimate.
      effort:
        skill.taskReferences.length === 1
          ? (skillSequencePolicyV1.effortBySkill[skill.skillSlug] ?? null)
          : null,
    }));

  const staged = layers(ordered, edges);
  if (!staged) return { status: "unavailable", reason: "invalid-policy" };
  const sequence = skillDevelopmentSequenceSchema.safeParse({
    sequenceVersion: skillSequencePolicyV1.sequenceVersion,
    planningVersion,
    catalogVersion,
    role: { slug: targetRole.slug, label: targetRole.label },
    roadmapSource: "preview",
    stages: staged.map((skills, index) => ({
      position: index + 1,
      skillSlugs: skills.map(({ skillSlug }) => skillSlug),
    })),
    skills: staged.flat(),
    dependencies: edges
      .filter(({ toSkillSlug }) => groups.has(toSkillSlug))
      .map((edge) => ({
        edge,
        predecessorInSequence: groups.has(edge.fromSkillSlug),
      })),
  });
  return sequence.success
    ? { status: "ready", sequence: sequence.data }
    : { status: "unavailable", reason: "invalid-policy" };
}
