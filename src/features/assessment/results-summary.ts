const practiceBySkill = new Map([
  [
    "html",
    "Practise choosing semantic elements and checking how buttons behave inside forms.",
  ],
  [
    "css",
    "Practise tracing which selector wins, then inspect a layout at a narrow viewport.",
  ],
  [
    "javascript",
    "Practise predicting what array methods and async functions return before running your examples.",
  ],
  [
    "accessibility",
    "Review a form and an icon control using your keyboard and your browser’s accessibility inspector.",
  ],
]);

export function describeSkill(skill: {
  skillSlug: string;
  awardedPoints: number;
  maxPoints: number;
  questionCount: number;
}) {
  const practice =
    practiceBySkill.get(skill.skillSlug) ??
    "Revisit the questions for this skill and practise a similar example.";
  if (skill.questionCount < 2) return { status: "Limited evidence", practice } as const;
  if (skill.awardedPoints * 4 >= skill.maxPoints * 3) {
    return { status: "Strength in this attempt", practice: null } as const;
  }
  return { status: "Practice priority", practice } as const;
}

type Score = { totalPoints: number | null; maxPoints: number | null };

export function scoreChange(current: Score, previous: Score) {
  if (
    current.totalPoints === null ||
    previous.totalPoints === null ||
    current.maxPoints === null ||
    current.maxPoints !== previous.maxPoints
  )
    return null;
  return current.totalPoints - previous.totalPoints;
}
