import "server-only";

import { z } from "zod";
import type { AnswerSet, FieldFeedback } from "@/features/assessment/model";
import { type AssessmentBank, questionPoints } from "./bank";

export const attemptIdSchema = z.uuid();
const answerValue = z.string().trim().max(160);

export function readAnswers(bank: AssessmentBank, form: FormData, complete: boolean) {
  const known = new Map(
    bank.questions.flatMap((question) =>
      question.fields.map((field) => {
        const key: string = `answer.${question.id}.${field.id}`;
        return [key, { question, field }] as const;
      }),
    ),
  );
  const answers: AnswerSet = {};
  const seen = new Set<string>();
  for (const [key, value] of form) {
    if (!key.startsWith("answer.")) continue;
    const item = known.get(key);
    const parsed = answerValue.safeParse(value);
    if (
      !item ||
      seen.has(key) ||
      !parsed.success ||
      (parsed.data &&
        item.field.type === "choice" &&
        !item.field.options.some((option) => option.id === parsed.data))
    ) {
      return {
        ok: false,
        error:
          "One or more answers are invalid. Use the options shown or a short text response.",
      } as const;
    }
    seen.add(key);
    if (parsed.data) (answers[item.question.id] ??= {})[item.field.id] = parsed.data;
  }
  if (complete) {
    for (const question of bank.questions) {
      if (question.fields.some((field) => !answers[question.id]?.[field.id])) {
        return {
          ok: false,
          error: `Answer every part of “${question.title}” before submitting. You can save a draft instead.`,
          missingQuestionId: question.id,
        } as const;
      }
    }
  }
  return { ok: true, answers } as const;
}

function normalizeText(value: string, fieldId: string) {
  const normalized = value.trim().toLowerCase();
  if (fieldId === "declaration") {
    const match = /^([a-z-]+)\s*:\s*([a-z\d.-]+)\s*;?$/.exec(normalized);
    return match ? `${match[1]}:${match[2]}` : "";
  }
  return normalized.replace(/\s+/g, " ").replace(/[.!]$/, "");
}

export function gradeAssessment(bank: AssessmentBank, answers: AnswerSet) {
  const skills = new Map<
    string,
    {
      skillSlug: string;
      awardedPoints: number;
      maxPoints: number;
      questionCount: number;
    }
  >();
  const responses = bank.questions.map((question) => {
    const response = answers[question.id] ?? {};
    const feedback: FieldFeedback[] = question.fields.map((field) => {
      const answer = response[field.id] ?? "";
      const graded = field.type === "text" ? normalizeText(answer, field.id) : answer;
      return {
        label: field.label,
        answer:
          field.type === "choice"
            ? (field.options.find((option) => option.id === answer)?.label ?? "")
            : answer,
        awarded: field.accepted.includes(graded) ? field.points : 0,
        maximum: field.points,
        explanation: field.explanation,
      };
    });
    const awardedPoints = feedback.reduce((total, field) => total + field.awarded, 0);
    const summary = skills.get(question.skill) ?? {
      skillSlug: question.skill,
      awardedPoints: 0,
      maxPoints: 0,
      questionCount: 0,
    };
    summary.awardedPoints += awardedPoints;
    summary.maxPoints += questionPoints(question);
    summary.questionCount++;
    skills.set(question.skill, summary);
    return { questionId: question.id, answers: response, awardedPoints, feedback };
  });
  const evidence = [...skills.values()];
  return {
    responses,
    evidence,
    totalPoints: evidence.reduce((total, skill) => total + skill.awardedPoints, 0),
    maxPoints: evidence.reduce((total, skill) => total + skill.maxPoints, 0),
  };
}
