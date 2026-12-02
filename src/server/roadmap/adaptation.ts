import "server-only";

import { getCareerRoleDefinition } from "@/server/career-intelligence/role-catalog";
import { roadmapPreviewSchema, type RoadmapPreview } from "./contract";
import { deriveSkillDevelopmentSequence } from "./skill-sequence-derive";

export const roadmapAdaptationPolicyV1 = Object.freeze({
  version: 1,
  planningVersion: 1,
  catalogVersion: 1,
  sequenceVersion: 1,
});

type Milestone = RoadmapPreview["milestones"][number];
type Task = Milestone["tasks"][number];
type Skill = Task["skillSlug"];
type TaskContext = {
  taskKey: string;
  purpose: Task["purpose"];
  evidence: Task["evidence"];
};
type LearningChange =
  "task-purpose-changed" | "exercise-changed" | "relative-order-changed";
type SkillChange = {
  skillSlug: Skill;
  decision: "keep" | "revise";
  reason:
    | "new-same-role-evidence"
    | "learning-unchanged"
    | "insufficient-new-evidence"
    | "preserved-saved-order"
    | "career-goal-changed";
  learningChanges: LearningChange[];
  previous: TaskContext[];
  candidate: TaskContext[];
};
type NextWork = { stage: number; taskKeys: string[] } | null;
type UnavailableReason =
  | "no-active-roadmap"
  | "unsupported-goal"
  | "incompatible-versions"
  | "invalid-preview"
  | "sequence-unavailable";

export type RoadmapAdaptationDecision = { policyVersion: number } & (
  | { status: "unavailable"; reason: UnavailableReason }
  | {
      status: "keep";
      reason: "learning-plan-unchanged" | "all-tasks-complete";
      skillChanges: SkillChange[];
      nextWork: NextWork;
    }
  | {
      status: "propose-revision";
      reason: "new-same-role-evidence" | "career-goal-changed";
      candidate: RoadmapPreview;
      skillChanges: SkillChange[];
      progress: { eligibleTaskKeys: string[]; historyOnlyTaskKeys: string[] };
      nextWork: NextWork;
    }
);

function parsePreview(value: unknown) {
  const parsed = roadmapPreviewSchema.safeParse(value);
  if (parsed.success) {
    return parsed.data.planningVersion === roadmapAdaptationPolicyV1.planningVersion &&
      parsed.data.catalogVersion === roadmapAdaptationPolicyV1.catalogVersion
      ? parsed.data
      : "incompatible-versions";
  }
  if (value && typeof value === "object") {
    if (
      "targetRole" in value &&
      value.targetRole &&
      typeof value.targetRole === "object" &&
      "slug" in value.targetRole &&
      typeof value.targetRole.slug === "string" &&
      !getCareerRoleDefinition(value.targetRole.slug)
    )
      return "unsupported-goal";
    if (
      ("planningVersion" in value &&
        Number.isSafeInteger(value.planningVersion) &&
        value.planningVersion !== roadmapAdaptationPolicyV1.planningVersion) ||
      ("catalogVersion" in value &&
        Number.isSafeInteger(value.catalogVersion) &&
        value.catalogVersion !== roadmapAdaptationPolicyV1.catalogVersion)
    )
      return "incompatible-versions";
  }
  return "invalid-preview";
}

function tasksBySkill(preview: RoadmapPreview) {
  const groups = new Map<Skill, Task[]>();
  for (const { tasks } of preview.milestones) {
    for (const task of tasks) {
      const group = groups.get(task.skillSlug) ?? [];
      group.push(task);
      groups.set(task.skillSlug, group);
    }
  }
  return groups;
}

function describe(tasks: readonly Task[]): TaskContext[] {
  return tasks.map(({ id, purpose, evidence }) => ({ taskKey: id, purpose, evidence }));
}

function matchesCriteria(before: Task, after: Task) {
  return (
    before.objective === after.objective &&
    before.completionCriteria.length === after.completionCriteria.length &&
    before.completionCriteria.every(
      (criterion, index) => criterion === after.completionCriteria[index],
    )
  );
}

function learningChanges(
  before: readonly Task[],
  after: readonly Task[],
  orderChanged: boolean,
): LearningChange[] {
  const changes: LearningChange[] = [];
  if (
    before.length !== after.length ||
    before.some(({ purpose }, index) => purpose !== after[index]?.purpose)
  ) {
    changes.push("task-purpose-changed");
  }
  if (
    before.length === after.length &&
    before.some(
      (task, index) =>
        !matchesCriteria(task, after[index]) || task.activity !== after[index].activity,
    )
  ) {
    changes.push("exercise-changed");
  }
  if (orderChanged) changes.push("relative-order-changed");
  return changes;
}

function hasNewActionableEvidence(
  before: readonly Task[],
  after: readonly Task[],
  savedEvidenceTime: number,
) {
  const prior = before.flatMap(({ evidence }) =>
    evidence.assessment?.scope === "same-role" ? [evidence.assessment] : [],
  );
  const latestPriorTime = Math.max(
    ...prior.map(({ submittedAt }) => Date.parse(submittedAt)),
  );
  return after.some(({ evidence }) => {
    const assessment = evidence.assessment;
    return (
      assessment?.scope === "same-role" &&
      evidence.limitation === null &&
      assessment.questionCount > 1 &&
      Date.parse(assessment.submittedAt) > savedEvidenceTime &&
      !prior.some(
        (old) =>
          Date.parse(old.submittedAt) === latestPriorTime &&
          old.awardedPoints === assessment.awardedPoints &&
          old.maxPoints === assessment.maxPoints &&
          old.questionCount === assessment.questionCount,
      )
    );
  });
}

function changedRelativeOrder(
  skill: Skill,
  current: Map<Skill, Task[]>,
  candidate: Map<Skill, Task[]>,
) {
  const before = current.get(skill)?.[0];
  const after = candidate.get(skill)?.[0];
  if (!before || !after) return false;
  return [...current.entries()].some(([peer, [previousTask]]) => {
    const nextTask = candidate.get(peer)?.[0];
    return (
      peer !== skill &&
      previousTask.priority === before.priority &&
      nextTask !== undefined &&
      previousTask.position < before.position !== nextTask.position < after.position
    );
  });
}

function mergeCandidate(
  current: RoadmapPreview,
  fresh: RoadmapPreview,
  changedSkills: ReadonlySet<Skill>,
) {
  let position = 0;
  const milestones = (["core", "supporting"] as const).flatMap((id): Milestone[] => {
    const saved = current.milestones.find((milestone) => milestone.id === id);
    const proposed = fresh.milestones.find((milestone) => milestone.id === id);
    const milestone = saved ?? proposed;
    if (!milestone) return [];

    const retained =
      saved?.tasks.filter(({ skillSlug }) => !changedSkills.has(skillSlug)) ?? [];
    const freshTasks = proposed?.tasks ?? [];
    const slots = new Map<number, Task[]>();
    for (const replacement of freshTasks.filter(({ skillSlug }) =>
      changedSkills.has(skillSlug),
    )) {
      // Anchor each replacement after the last retained task that precedes it in the fresh plan.
      // Retained tasks keep their relative order and their original evidence.
      const slot =
        retained.findLastIndex((task) =>
          freshTasks.some(
            (freshTask) =>
              freshTask.skillSlug === task.skillSlug &&
              freshTask.position < replacement.position,
          ),
        ) + 1;
      slots.set(slot, [...(slots.get(slot) ?? []), replacement]);
    }
    const tasks = retained.flatMap((task, index) => [
      ...(slots.get(index) ?? []),
      task,
    ]);
    tasks.push(...(slots.get(retained.length) ?? []));
    return tasks.length
      ? [
          {
            ...milestone,
            tasks: tasks.map((task) => ({ ...task, position: ++position })),
          },
        ]
      : [];
  });
  return roadmapPreviewSchema.safeParse({ ...current, milestones });
}

function suggestNextWork(
  preview: RoadmapPreview,
  completed: ReadonlySet<string>,
): NextWork | undefined {
  const result = deriveSkillDevelopmentSequence(preview);
  if (
    result.status !== "ready" ||
    result.sequence.sequenceVersion !== roadmapAdaptationPolicyV1.sequenceVersion
  )
    return undefined;
  for (const { position, skillSlugs } of result.sequence.stages) {
    const taskKeys = result.sequence.skills
      .filter(({ skillSlug }) => skillSlugs.includes(skillSlug))
      .flatMap(({ taskReferences }) => taskReferences.map(({ taskKey }) => taskKey))
      .filter((taskKey) => !completed.has(taskKey));
    if (taskKeys.length) return { stage: position, taskKeys };
  }
  return null;
}

export function evaluateRoadmapAdaptation({
  current,
  completedTaskKeys,
  candidate,
  policyVersion,
}: {
  current: unknown;
  completedTaskKeys: readonly string[];
  candidate: unknown;
  policyVersion: number;
}): RoadmapAdaptationDecision {
  const policy = roadmapAdaptationPolicyV1;
  const unavailable = (reason: UnavailableReason) =>
    ({ status: "unavailable", reason, policyVersion: policy.version }) as const;
  if (policyVersion !== policy.version) return unavailable("incompatible-versions");
  if (current == null) return unavailable("no-active-roadmap");
  if (candidate == null) return unavailable("unsupported-goal");

  const saved = parsePreview(current);
  if (typeof saved === "string") return unavailable(saved);
  const fresh = parsePreview(candidate);
  if (typeof fresh === "string") return unavailable(fresh);
  const sameRole = saved.targetRole.slug === fresh.targetRole.slug;
  const before = tasksBySkill(saved);
  const after = tasksBySkill(fresh);
  // The planner uses one latest submission. Compare its provenance to the saved evidence, not the roadmap creation time.
  const savedEvidenceTime = Math.max(
    ...saved.milestones.flatMap(({ tasks }) =>
      tasks.flatMap(({ evidence }) =>
        evidence.assessment?.scope === "same-role"
          ? [Date.parse(evidence.assessment.submittedAt)]
          : [],
      ),
    ),
  );
  const skillChanges: SkillChange[] = [];
  const changedSkills = new Set<Skill>();
  for (const skillSlug of new Set([...before.keys(), ...after.keys()])) {
    const previousTasks = before.get(skillSlug) ?? [];
    const candidateTasks = after.get(skillSlug) ?? [];
    const previous = describe(previousTasks);
    const proposed = describe(candidateTasks);
    const changes = learningChanges(
      previousTasks,
      candidateTasks,
      sameRole && changedRelativeOrder(skillSlug, before, after),
    );
    if (
      sameRole &&
      changes.length === 0 &&
      JSON.stringify(previous) === JSON.stringify(proposed)
    )
      continue;

    const revise =
      !sameRole ||
      (changes.length > 0 &&
        hasNewActionableEvidence(previousTasks, candidateTasks, savedEvidenceTime));
    if (revise) changedSkills.add(skillSlug);
    skillChanges.push({
      skillSlug,
      decision: revise ? "revise" : "keep",
      reason: !sameRole
        ? "career-goal-changed"
        : revise
          ? "new-same-role-evidence"
          : changes.length
            ? "insufficient-new-evidence"
            : "learning-unchanged",
      learningChanges: changes,
      previous,
      candidate: proposed,
    });
  }

  const completed = new Set(completedTaskKeys);
  let nextPreview = fresh;
  if (sameRole) {
    // Preserving other skills can make a requested reorder a no-op. Drop those
    // replacements and recheck, so they cannot generate a provenance-only revision.
    while (changedSkills.size > 0) {
      const merged = mergeCandidate(saved, fresh, changedSkills);
      if (!merged.success) return unavailable("invalid-preview");
      nextPreview = merged.data;
      const mergedTasks = tasksBySkill(nextPreview);
      let removed = false;
      for (const change of skillChanges) {
        const { skillSlug } = change;
        if (!changedSkills.has(skillSlug)) continue;
        change.learningChanges = learningChanges(
          before.get(skillSlug) ?? [],
          mergedTasks.get(skillSlug) ?? [],
          changedRelativeOrder(skillSlug, before, mergedTasks),
        );
        if (change.learningChanges.length > 0) continue;
        changedSkills.delete(skillSlug);
        change.decision = "keep";
        change.reason = "preserved-saved-order";
        removed = true;
      }
      if (!removed) break;
    }
  }

  if (sameRole && changedSkills.size === 0) {
    const nextWork = suggestNextWork(saved, completed);
    if (nextWork === undefined) return unavailable("sequence-unavailable");
    return {
      status: "keep",
      reason: nextWork ? "learning-plan-unchanged" : "all-tasks-complete",
      skillChanges,
      nextWork,
      policyVersion: policy.version,
    };
  }

  const byKey = new Map(
    nextPreview.milestones.flatMap(({ tasks }) =>
      tasks.map((task) => [task.id, task] as const),
    ),
  );
  const eligibleTaskKeys: string[] = [];
  const historyOnlyTaskKeys: string[] = [];
  for (const task of saved.milestones.flatMap(({ tasks }) => tasks)) {
    if (!completed.has(task.id)) continue;
    const updated = byKey.get(task.id);
    (sameRole && updated && matchesCriteria(task, updated)
      ? eligibleTaskKeys
      : historyOnlyTaskKeys
    ).push(task.id);
  }
  const nextWork = suggestNextWork(nextPreview, new Set(eligibleTaskKeys));
  if (nextWork === undefined) return unavailable("sequence-unavailable");
  return {
    status: "propose-revision",
    reason: sameRole ? "new-same-role-evidence" : "career-goal-changed",
    candidate: nextPreview,
    skillChanges,
    nextWork,
    policyVersion: policy.version,
    progress: { eligibleTaskKeys, historyOnlyTaskKeys },
  };
}
