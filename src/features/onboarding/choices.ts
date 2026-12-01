export const educationLevels = [
  ["diploma", "Diploma"],
  ["undergraduate", "Undergraduate"],
  ["postgraduate", "Postgraduate"],
  ["other", "Other"],
] as const;

export type EducationLevel = (typeof educationLevels)[number][0];

const degreesByLevel: Record<Exclude<EducationLevel, "other">, readonly string[]> = {
  diploma: ["Diploma", "Polytechnic", "Technical Diploma", "Other"],
  undergraduate: ["B.Tech / B.E.", "BCA", "B.Sc.", "B.Com.", "B.A.", "BBA", "Other"],
  postgraduate: ["M.Tech / M.E.", "MCA", "M.Sc.", "M.Com.", "M.A.", "MBA", "Other"],
};

export function programOptions(
  educationLevel: EducationLevel | "",
  saved?: { educationLevel: EducationLevel; program: string },
): readonly string[] {
  if (!educationLevel || educationLevel === "other") return [];
  const options = degreesByLevel[educationLevel];
  if (saved?.educationLevel === educationLevel && !options.includes(saved.program)) {
    return [...options, saved.program];
  }
  return options;
}

export const academicStatuses = [
  ["year-1", "First year"],
  ["year-2", "Second year"],
  ["year-3", "Third year"],
  ["year-4", "Fourth year"],
  ["year-5-plus", "Fifth year or later"],
  ["graduated", "Graduated"],
] as const;

const academicYearsByProgram = new Map([
  ["B.Tech / B.E.", 4],
  ["BCA", 3],
  ["B.Sc.", 3],
  ["B.Com.", 3],
  ["B.A.", 3],
  ["BBA", 3],
  ["MCA", 2],
  ["M.Tech / M.E.", 2],
  ["MBA", 2],
  ["Diploma", 3],
  ["Polytechnic", 3],
  ["Technical Diploma", 3],
]);

export function academicStatusOptions(
  educationLevel: EducationLevel | "",
  program: string,
) {
  const years =
    educationLevel === "other" ? undefined : academicYearsByProgram.get(program);
  return years === undefined
    ? academicStatuses
    : academicStatuses.filter(
        ([status], index) => status === "graduated" || index < years,
      );
}

export function compatibleAcademicStatus(
  educationLevel: EducationLevel | "",
  program: string,
  status: string,
) {
  return academicStatusOptions(educationLevel, program).some(
    ([value]) => value === status,
  )
    ? status
    : "";
}

export const confidenceLevels = [
  [1, "Just starting"],
  [2, "Can follow an example"],
  [3, "Can do basic tasks independently"],
  [4, "Comfortable applying it"],
] as const;

export type OnboardingStep = 1 | 2 | 3;

export function nextOnboardingStep(completedStep: 0 | OnboardingStep): OnboardingStep {
  return completedStep === 0 ? 1 : completedStep === 1 ? 2 : 3;
}
