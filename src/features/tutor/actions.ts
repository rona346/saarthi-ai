"use server";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getVerifiedStudent } from "@/server/auth/session";
import {
  tutorContractVersion,
  tutorError,
  tutorRequestSchema,
  tutorResponseSchema,
  type TutorRequest,
  type TutorResponse,
} from "@/server/tutor/contract";
import { explainTutorOffline } from "@/server/tutor/offline-explanation";
import { gradeTutorPractice, startTutorPractice } from "@/server/tutor/practice";

const payloadKinds = {
  explain: "offline-explanation",
  "start-practice": "practice",
  "grade-practice": "practice-feedback",
} as const;

async function runTutorAction(
  input: unknown,
  operation: TutorRequest["operation"],
  service: (input: TutorRequest) => Promise<TutorResponse>,
): Promise<TutorResponse> {
  const candidateId = z
    .uuid()
    .safeParse(
      input && typeof input === "object" && "requestId" in input
        ? input.requestId
        : null,
    );
  const requestId = candidateId.success ? candidateId.data : randomUUID();
  const failure = (code: Parameters<typeof tutorError>[0]): TutorResponse => ({
    version: tutorContractVersion,
    requestId,
    ok: false,
    error: tutorError(code),
  });
  try {
    if (!(await getVerifiedStudent())) return failure("unauthenticated");
    const request = tutorRequestSchema.safeParse(input);
    if (!request.success || request.data.operation !== operation)
      return failure("invalid-input");
    const result = tutorResponseSchema.safeParse(await service(request.data));
    if (
      !result.success ||
      result.data.requestId !== requestId ||
      (result.data.ok && result.data.payload.kind !== payloadKinds[operation])
    )
      return failure("feature-unavailable");
    return result.data;
  } catch {
    return failure("feature-unavailable");
  }
}

export async function explainTutorAction(input: unknown) {
  return runTutorAction(input, "explain", explainTutorOffline);
}

export async function startTutorPracticeAction(input: unknown) {
  return runTutorAction(input, "start-practice", startTutorPractice);
}

export async function gradeTutorPracticeAction(input: unknown) {
  return runTutorAction(input, "grade-practice", gradeTutorPractice);
}
