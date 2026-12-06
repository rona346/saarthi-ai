import "server-only";

import { describeSkill, scoreChange } from "@/features/assessment/results-summary";
import type {
  AssessmentScore,
  AssessmentVersion,
  SkillProgress,
  StudentProgress,
  TaskProgress,
} from "./contract";

type Skill = { skillSlug: string; label: string };

type SavedTask = Skill & {
  id: string;
  milestoneId: string;
  completion: "recorded" | "carried-forward" | null;
};

export type SubmittedAttempt = {
  version: AssessmentVersion;
  attemptNumber: number;
  submittedAt: Date;
  awardedPoints: number;
  maxPoints: number;
};

export type ProgressInput = {
  roadmap: {
    roleSlug: string;
    revision: number;
    milestoneIds: readonly string[];
    tasks: readonly SavedTask[];
  } | null;
  savedGoal: string | null;
  attempts: readonly SubmittedAttempt[];
  latestEvidence: readonly (Skill & {
    awardedPoints: number;
    maxPoints: number;
    questionCount: number;
  })[];
  selfReported: readonly (Skill & { confidence: 1 | 2 | 3 | 4 })[];
};

function countTasks(tasks: readonly SavedTask[]): TaskProgress {
  return {
    source: "student-marked",
    total: tasks.length,
    completed: tasks.filter((task) => task.completion !== null).length,
    carriedForward: tasks.filter((task) => task.completion === "carried-forward")
      .length,
  };
}

function assessmentScore(attempt: SubmittedAttempt): AssessmentScore {
  return {
    source: "assessment-verified",
    submittedAt: attempt.submittedAt.toISOString(),
    awardedPoints: attempt.awardedPoints,
    maxPoints: attempt.maxPoints,
  };
}

export function calculateStudentProgress(input: ProgressInput): StudentProgress {
  const { roadmap, savedGoal } = input;
  const tasks = [...new Map(roadmap?.tasks.map((task) => [task.id, task])).values()];
  const attempts = [...input.attempts].sort(
    (a, b) =>
      b.submittedAt.getTime() - a.submittedAt.getTime() ||
      b.attemptNumber - a.attemptNumber ||
      a.version.id.localeCompare(b.version.id, "en"),
  );
  const [latest] = attempts;
  const version = latest && {
    id: latest.version.id,
    number: latest.version.number,
    roleSlug: latest.version.roleSlug,
  };
  let assessment: StudentProgress["assessment"] = { status: "no-data" };
  if (latest && version) {
    const previous = attempts
      .slice(1)
      .find(
        (attempt) =>
          attempt.version.id === latest.version.id &&
          attempt.version.number === latest.version.number &&
          attempt.version.roleSlug === latest.version.roleSlug &&
          attempt.maxPoints === latest.maxPoints,
      );
    const pointChange =
      previous &&
      scoreChange(
        { totalPoints: latest.awardedPoints, maxPoints: latest.maxPoints },
        { totalPoints: previous.awardedPoints, maxPoints: previous.maxPoints },
      );
    assessment = {
      status: "ready",
      version,
      latest: assessmentScore(latest),
      comparison:
        previous && typeof pointChange === "number"
          ? { status: "ready", previous: assessmentScore(previous), pointChange }
          : { status: "limited-evidence" },
    };
  }

  const skills = new Map<string, SkillProgress>();
  function skillProgress({ skillSlug, label }: Skill) {
    const skill = skills.get(skillSlug) ?? {
      skillSlug,
      label,
      tasks: null,
      assessment: null,
      confidence: null,
    };
    skills.set(skillSlug, skill);
    return skill;
  }

  for (const skillTasks of Object.values(
    Object.groupBy(tasks, (task) => task.skillSlug),
  )) {
    const [first] = skillTasks ?? [];
    if (first && skillTasks) skillProgress(first).tasks = countTasks(skillTasks);
  }
  if (latest && version) {
    for (const evidence of input.latestEvidence) {
      const targetRole = savedGoal ?? roadmap?.roleSlug;
      skillProgress(evidence).assessment = {
        source: "assessment-verified",
        version,
        submittedAt: latest.submittedAt.toISOString(),
        awardedPoints: evidence.awardedPoints,
        maxPoints: evidence.maxPoints,
        questionCount: evidence.questionCount,
        status:
          describeSkill(evidence).status === "Limited evidence"
            ? "limited-evidence"
            : "ready",
        roleRelevance: !targetRole
          ? "no-target-role"
          : targetRole === latest.version.roleSlug
            ? "same-role"
            : "different-role",
      };
    }
  }
  for (const rating of input.selfReported) {
    skillProgress(rating).confidence = {
      source: "self-reported",
      rating: rating.confidence,
      maxRating: 4,
    };
  }

  const items = [...skills.values()].sort((a, b) =>
    a.skillSlug.localeCompare(b.skillSlug, "en"),
  );
  let currentRoadmap: StudentProgress["roadmap"] = { status: "no-data" };
  if (roadmap && tasks.length > 0) {
    const milestones = new Set(roadmap.milestoneIds);
    const byMilestone = Object.groupBy(tasks, (task) => task.milestoneId);
    let completed = 0;
    for (const id of milestones) {
      const milestoneTasks = byMilestone[id];
      if (milestoneTasks?.length && milestoneTasks.every((task) => task.completion))
        completed++;
    }
    currentRoadmap = {
      status: "ready",
      roleSlug: roadmap.roleSlug,
      revision: roadmap.revision,
      tasks: countTasks(tasks),
      milestones: { completed, total: milestones.size },
    };
  }
  return {
    roadmap: currentRoadmap,
    assessment,
    skills: items.length ? { status: "ready", items } : { status: "no-data" },
  };
}
