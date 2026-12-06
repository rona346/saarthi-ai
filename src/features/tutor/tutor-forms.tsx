"use client";

import { useActionState, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Badge, Surface } from "@/components/ui/surface";
import type { TutorRequest, TutorResponse } from "@/server/tutor/contract";
import {
  explainTutorAction,
  gradeTutorPracticeAction,
  startTutorPracticeAction,
} from "./actions";

type FormResult = TutorResponse | "request-failed" | null;
type TutorSelection = Pick<
  Extract<TutorRequest, { operation: "explain" }>,
  "target" | "language"
>;
type PracticeQuestion = Extract<
  Extract<TutorResponse, { ok: true }>["payload"],
  { kind: "practice" }
>;

export function beginTutorSubmission(pending: boolean, lock: { current: boolean }) {
  if (pending || lock.current) return false;
  lock.current = true;
  return true;
}

function useTutorAction(
  execute: (input: unknown) => Promise<TutorResponse>,
  input: (form: FormData) => Record<string, unknown>,
) {
  const lock = useRef(false);
  const [result, action, pending] = useActionState(
    async (_previous: FormResult, form: FormData): Promise<FormResult> => {
      try {
        return await execute({
          version: 1,
          requestId: crypto.randomUUID(),
          ...input(form),
        });
      } catch {
        return "request-failed";
      } finally {
        lock.current = false;
      }
    },
    null,
  );
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (!beginTutorSubmission(pending, lock)) event.preventDefault();
  }
  return { result, action, pending, onSubmit };
}

function TutorActionMessage({
  result,
  pending,
  pendingLabel,
  successLabel,
}: {
  result: FormResult;
  pending: boolean;
  pendingLabel: string;
  successLabel?: string;
}) {
  const error =
    result && result !== "request-failed" && !result.ok ? result.error : null;
  return (
    <>
      <p role="status" className="sr-only">
        {pending ? pendingLabel : successLabel}
      </p>
      {!pending && (error || result === "request-failed") && (
        <p role="alert" className="text-destructive text-sm">
          {error?.message ??
            "We couldn’t complete your request. Try again when you’re ready."}
          {error?.retryAfterSeconds
            ? ` Try again in ${error.retryAfterSeconds} seconds.`
            : ""}
        </p>
      )}
    </>
  );
}

export function TutorExplanationForm({
  selection,
  examples,
  question,
  onQuestionChange,
}: {
  selection: TutorSelection;
  examples: readonly string[];
  question: string;
  onQuestionChange: (question: string) => void;
}) {
  const available = examples.length > 0;
  const { result, action, pending, onSubmit } = useTutorAction(
    explainTutorAction,
    (form) => ({
      operation: "explain",
      ...selection,
      question: form.get("question"),
    }),
  );
  const explanation =
    result &&
    result !== "request-failed" &&
    result.ok &&
    result.payload.kind === "offline-explanation"
      ? result.payload
      : null;
  return (
    <Surface className="grid min-w-0 content-start gap-4 p-5 sm:p-6">
      <h2 className="text-ink text-xl font-semibold">Offline explanation</h2>
      {available ? (
        <div className="text-muted-foreground grid gap-1 text-sm">
          <p>Try one of these supported questions.</p>
          <ul className="list-disc space-y-1 pl-5">
            {examples.map((example) => (
              <li key={example}>{example}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-muted-foreground text-sm" role="status">
          No offline explanations are available for this topic.
        </p>
      )}
      <form action={action} onSubmit={onSubmit} className="grid gap-3">
        <label htmlFor="tutor-question" className="text-sm font-semibold">
          Your question
        </label>
        <textarea
          id="tutor-question"
          name="question"
          rows={4}
          required
          maxLength={1200}
          disabled={pending || !available}
          value={question}
          onChange={(event) => onQuestionChange(event.target.value)}
          aria-describedby="tutor-question-help"
          placeholder="What would you like help understanding?"
          className="border-border bg-background focus-visible:ring-ring w-full resize-y rounded-xl border px-3 py-2.5 text-base focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60"
        />
        <p id="tutor-question-help" className="text-muted-foreground text-sm">
          Up to 1,200 characters. Leave out personal details and passwords.
        </p>
        <Button
          type="submit"
          disabled={pending || !available || !question.trim()}
          className="h-11 w-fit px-4"
        >
          {pending ? "Getting an explanation…" : "Get an explanation"}
        </Button>
        <TutorActionMessage
          result={result}
          pending={pending}
          pendingLabel="The tutor is preparing your explanation."
          successLabel={explanation ? "Explanation ready." : undefined}
        />
      </form>
      {!pending && explanation && (
        <section
          aria-label="Offline explanation result"
          aria-live="polite"
          className="border-border grid gap-3 border-t pt-4 break-words"
        >
          <p className="whitespace-pre-wrap">{explanation.explanation}</p>
          <h3 className="font-semibold">Example</h3>
          <pre className="bg-canvas rounded-lg p-3 text-sm break-words whitespace-pre-wrap">
            <code>{explanation.example}</code>
          </pre>
          <h3 className="font-semibold">Key takeaway</h3>
          <p className="whitespace-pre-wrap">{explanation.takeaway}</p>
        </section>
      )}
    </Surface>
  );
}

export function TutorPracticeQuestion({ question }: { question: PracticeQuestion }) {
  const [selected, setSelected] = useState("");
  const { result, action, pending, onSubmit } = useTutorAction(
    gradeTutorPracticeAction,
    (form) => ({
      operation: "grade-practice",
      ticket: question.ticket,
      selectedOptionId: form.get("selectedOptionId"),
    }),
  );
  const feedback =
    result &&
    result !== "request-failed" &&
    result.ok &&
    result.payload.kind === "practice-feedback"
      ? result.payload
      : null;
  return (
    <form
      action={action}
      onSubmit={onSubmit}
      className="border-border grid gap-3 border-t pt-4"
    >
      <fieldset disabled={pending || Boolean(feedback)} className="grid min-w-0 gap-2">
        <legend className="text-ink mb-3 px-0 font-semibold break-words">
          {question.prompt}
        </legend>
        {question.options.map(({ id, label }) => (
          <label
            key={id}
            className="border-border has-checked:border-primary has-checked:bg-mint grid min-h-11 grid-cols-[1rem_minmax(0,1fr)] items-start gap-3 rounded-xl border px-3 py-2.5"
          >
            <input
              type="radio"
              name="selectedOptionId"
              value={id}
              checked={selected === id}
              required
              onChange={() => setSelected(id)}
              className="accent-primary focus-visible:outline-ring mt-1 size-4 focus-visible:outline-2 focus-visible:outline-offset-2"
            />
            <span className="break-words">{label}</span>
          </label>
        ))}
      </fieldset>
      <details className="text-muted-foreground text-sm">
        <summary className="text-primary focus-visible:outline-ring flex min-h-11 w-fit cursor-pointer items-center rounded-sm font-semibold underline focus-visible:outline-2">
          Show hint
        </summary>
        <p className="break-words">{question.hint}</p>
      </details>
      {!feedback && (
        <Button
          type="submit"
          disabled={pending || !selected}
          className="h-11 w-fit px-4"
        >
          {pending ? "Checking your answer…" : "Check answer"}
        </Button>
      )}
      <TutorActionMessage
        result={result}
        pending={pending}
        pendingLabel="Checking your practice answer."
        successLabel={feedback ? "Practice feedback ready." : undefined}
      />
      {feedback && (
        <section
          aria-label="Practice feedback"
          aria-live="polite"
          className="bg-canvas grid gap-2 rounded-xl p-4 break-words"
        >
          <h3 className="text-ink font-semibold">
            {feedback.outcome === "correct" ? "Correct" : "Needs practice"}
          </h3>
          <Badge>Practice only</Badge>
          <p>{feedback.explanation}</p>
          <p>
            <span className="font-semibold">Next step</span>
            <br />
            {feedback.nextStep}
          </p>
        </section>
      )}
    </form>
  );
}

export function TutorPracticeForm({
  selection,
  topicLabel,
  available,
  supported,
}: {
  selection: TutorSelection;
  topicLabel: string;
  available: boolean;
  supported: boolean;
}) {
  const { result, action, pending, onSubmit } = useTutorAction(
    startTutorPracticeAction,
    () => ({
      operation: "start-practice",
      ...selection,
    }),
  );
  const question =
    result &&
    result !== "request-failed" &&
    result.ok &&
    result.payload.kind === "practice"
      ? result.payload
      : null;
  return (
    <Surface className="grid min-w-0 content-start gap-4 p-5 sm:p-6">
      <div className="grid gap-2">
        <Badge>Practice only</Badge>
        <h2 className="text-ink text-xl font-semibold">Skill practice</h2>
        <p className="font-medium">Practice topic: {topicLabel}</p>
        <p className="text-muted-foreground text-sm">
          Try one question and use the feedback to decide what to practise next.
        </p>
      </div>
      {(!available || !supported) && (
        <p className="text-muted-foreground text-sm" role="status">
          {supported
            ? "Skill practice is currently unavailable."
            : "Choose a topic with reviewed practice questions, such as HTML or CSS if they’re in your learning path."}
        </p>
      )}
      <form action={action} onSubmit={onSubmit} className="grid gap-2">
        <Button
          type="submit"
          variant="outline"
          disabled={pending || !available || !supported}
          className="h-11 w-fit px-4"
        >
          {pending
            ? "Preparing a question…"
            : question
              ? "Start another question"
              : "Start practice"}
        </Button>
        <TutorActionMessage
          result={result}
          pending={pending}
          pendingLabel="Preparing your practice question."
          successLabel={question ? "Practice question ready." : undefined}
        />
      </form>
      {!pending && question && (
        <TutorPracticeQuestion key={question.ticket} question={question} />
      )}
    </Surface>
  );
}
