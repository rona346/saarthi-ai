import "server-only";

import { eq } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { assessmentQuestions, assessmentVersions } from "@/server/db/schema/assessment";
import {
  bankFingerprint,
  frontendDiagnostic,
  questionPoints,
  type AssessmentBank,
} from "./bank";

type Question = AssessmentBank["questions"][number];
type Field = Question["fields"][number];

function choice(
  id: string,
  label: string,
  accepted: string,
  alternative: string,
): Field {
  return {
    id,
    label,
    type: "choice",
    options: [accepted, alternative].map((value) => ({ id: value, label: value })),
    points: 1,
    accepted: [accepted],
    explanation: "Synthetic choice rubric.",
  };
}

function text(id: string, label: string, accepted: string): Field {
  return {
    id,
    label,
    type: "text",
    points: 1,
    accepted: [accepted],
    explanation: "Synthetic text rubric.",
  };
}

export const syntheticBank: AssessmentBank = {
  ...frontendDiagnostic,
  title: "Synthetic diagnostic fixture",
  questions: [
    {
      id: "fixture-markup",
      skill: "html",
      kind: "mcq",
      title: "Fixture structure",
      prompt: "Choose a node.",
      fields: [choice("structure", "Node", "valid-node", "wrong-node")],
    },
    {
      id: "fixture-theme",
      skill: "css",
      kind: "mcq",
      title: "Fixture theme",
      prompt: "Choose a tint.",
      fields: [choice("tint", "Tint", "amber", "violet")],
    },
    {
      id: "fixture-transform",
      skill: "javascript",
      kind: "mcq",
      title: "Fixture collection",
      prompt: "Choose an operation.",
      fields: [choice("operation", "Operation", "collect", "skip")],
    },
    {
      id: "fixture-control",
      skill: "html",
      kind: "code",
      title: "Fixture control",
      prompt: "Choose a behavior.",
      fields: [choice("behavior", "Behavior", "silent", "loud")],
    },
    {
      id: "fixture-timing",
      skill: "javascript",
      kind: "code",
      title: "Fixture timing",
      prompt: "Choose timing.",
      fields: [choice("timing", "Timing", "later", "early")],
    },
    {
      id: "fixture-caption",
      skill: "accessibility",
      kind: "code",
      title: "Fixture caption",
      prompt: "Choose a relationship.",
      fields: [choice("relationship", "Relationship", "paired", "unpaired")],
    },
    {
      id: "fixture-layout",
      skill: "css",
      kind: "practical",
      title: "Fixture layout",
      prompt: "Enter spacing and choose a preview.",
      fields: [
        text("declaration", "Spacing", "gap:7px"),
        choice("preview", "Preview", "compact", "spacious"),
      ],
    },
    {
      id: "fixture-signal",
      skill: "accessibility",
      kind: "practical",
      title: "Fixture signal",
      prompt: "Choose a control and name it.",
      fields: [
        choice("control", "Control", "switch", "dial"),
        text("name", "Name", "toggle demo music"),
      ],
    },
  ],
};

export async function seedSyntheticBank(db: PgDatabase<PgQueryResultHKT>) {
  await db.transaction(async (tx) => {
    await tx
      .delete(assessmentQuestions)
      .where(eq(assessmentQuestions.versionId, syntheticBank.id));
    await tx
      .update(assessmentVersions)
      .set({ fingerprint: bankFingerprint(syntheticBank) })
      .where(eq(assessmentVersions.id, syntheticBank.id));
    await tx.insert(assessmentQuestions).values(
      syntheticBank.questions.map((question, index) => ({
        versionId: syntheticBank.id,
        questionId: question.id,
        skillSlug: question.skill,
        kind: question.kind,
        position: index + 1,
        maxPoints: questionPoints(question),
      })),
    );
  });
}
