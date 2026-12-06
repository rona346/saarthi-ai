export const progressContractVersion = 1;

export type ProgressCount = { completed: number; total: number };

export type TaskProgress = ProgressCount & {
  source: "student-marked";
  /** Included in completed. These are not new completion events. */
  carriedForward: number;
};

export type AssessmentVersion = {
  id: string;
  number: number;
  roleSlug: string;
};

export type AssessmentScore = {
  source: "assessment-verified";
  submittedAt: string;
  awardedPoints: number;
  maxPoints: number;
};

export type AssessmentComparison =
  | { status: "limited-evidence" }
  | {
      status: "ready";
      previous: AssessmentScore;
      pointChange: number;
    };

export type AssessmentProgress =
  | { status: "no-data" }
  | {
      status: "ready";
      version: AssessmentVersion;
      latest: AssessmentScore;
      comparison: AssessmentComparison;
    };

export type RoadmapProgress =
  | { status: "no-data" }
  | {
      status: "ready";
      roleSlug: string;
      revision: number;
      tasks: TaskProgress;
      milestones: ProgressCount;
    };

export type SkillProgress = {
  skillSlug: string;
  label: string;
  tasks: TaskProgress | null;
  assessment: {
    source: "assessment-verified";
    version: AssessmentVersion;
    submittedAt: string;
    awardedPoints: number;
    maxPoints: number;
    questionCount: number;
    status: "ready" | "limited-evidence";
    roleRelevance: "same-role" | "different-role" | "no-target-role";
  } | null;
  confidence: {
    source: "self-reported";
    rating: 1 | 2 | 3 | 4;
    maxRating: 4;
  } | null;
};

export type StudentProgress = {
  roadmap: RoadmapProgress;
  assessment: AssessmentProgress;
  skills: { status: "no-data" } | { status: "ready"; items: SkillProgress[] };
};

export type StudentProgressResponse = { version: typeof progressContractVersion } & (
  | { status: "ready"; progress: StudentProgress }
  | { status: "unauthorized" }
  | { status: "unavailable" }
);
