"use client";

import {
  startTransition,
  useActionState,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Button } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";
import { saveDiagnostic, startDiagnostic } from "./actions";
import { questionKinds, type AnswerSet, type QuestionPrompt } from "./model";

export function StartDiagnosticForm({ retake }: { retake: boolean }) {
  const [state, action, pending] = useActionState(startDiagnostic, {});
  return (
    <form action={action} className="grid justify-items-start gap-3">
      <Button className="h-11 px-4" disabled={pending}>
        {pending ? "Opening…" : retake ? "Start a retake" : "Start diagnostic"}
      </Button>
      {state.error && (
        <p role="alert" className="text-destructive text-sm">
          {state.error}
        </p>
      )}
    </form>
  );
}

export function AttemptForm({
  id,
  questions,
  answers,
}: {
  id: string;
  questions: readonly QuestionPrompt[];
  answers: AnswerSet;
}) {
  const inFlight = useRef(false);
  const [mode, setMode] = useState<"draft" | "submit">("draft");
  const [state, action, pending] = useActionState(
    async (previous: Awaited<ReturnType<typeof saveDiagnostic>>, form: FormData) => {
      try {
        return await saveDiagnostic(previous, form);
      } finally {
        inFlight.current = false;
      }
    },
    {},
  );
  const unanswered =
    state.error && questions.find(({ id }) => id === state.missingQuestionId);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || inFlight.current) return;
    const form = new FormData(
      event.currentTarget,
      (event.nativeEvent as SubmitEvent).submitter,
    );
    if (!form.has("mode")) form.set("mode", "draft");
    inFlight.current = true;
    setMode(form.get("mode") === "submit" ? "submit" : "draft");
    startTransition(() => action(form));
  }

  return (
    <form action={action} onSubmit={submit} className="grid gap-4">
      <input type="hidden" name="attemptId" value={id} />
      {questions.map((question, index) => (
        <Surface key={question.id} className="grid min-w-0 gap-4 p-5 sm:p-6">
          <div>
            <p className="text-muted-foreground text-sm">
              {questionKinds[question.kind]}
            </p>
            <h2
              className="scroll-mt-6 text-xl font-semibold"
              id={`title-${question.id}`}
              tabIndex={-1}
            >
              {index + 1}. {question.title}
            </h2>
          </div>
          <p>{question.prompt}</p>
          {question.code && (
            <pre
              tabIndex={0}
              aria-label={`Code for ${question.title}`}
              className="overflow-x-auto rounded-xl bg-slate-950 p-4 text-sm text-white focus-visible:outline-2"
            >
              <code>{question.code}</code>
            </pre>
          )}
          {question.fields.map((field) => {
            const name = `answer.${question.id}.${field.id}`;
            const previous = answers[question.id]?.[field.id];
            if (field.type === "text") {
              return (
                <label key={field.id} className="grid gap-2 text-sm font-medium">
                  {field.label}
                  <input
                    name={name}
                    type="text"
                    maxLength={160}
                    defaultValue={previous ?? ""}
                    className="border-input bg-background focus-visible:outline-ring min-h-11 w-full rounded-lg border px-3 focus-visible:outline-2"
                  />
                </label>
              );
            }
            return (
              <fieldset key={field.id} className="grid min-w-0 gap-2">
                <legend className="mb-2 text-sm font-semibold">{field.label}</legend>
                {field.options.map((option) => (
                  <label
                    key={option.id}
                    className="border-border hover:bg-muted flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm"
                  >
                    <input
                      type="radio"
                      name={name}
                      value={option.id}
                      defaultChecked={previous === option.id}
                      className="accent-primary focus-visible:outline-ring size-4 shrink-0 focus-visible:outline-2"
                    />
                    <span>{option.label}</span>
                  </label>
                ))}
                <label className="flex w-fit cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                  <input
                    type="radio"
                    name={name}
                    value=""
                    defaultChecked={!previous}
                    className="accent-primary focus-visible:outline-ring size-4 shrink-0 focus-visible:outline-2"
                  />
                  Leave unanswered
                </label>
              </fieldset>
            );
          })}
        </Surface>
      ))}
      <Surface className="grid gap-3 p-5">
        <p className="text-muted-foreground text-sm">
          Save to return later. Submitting locks your answers and uses this attempt.
        </p>
        <div className="flex flex-wrap gap-3">
          <Button
            type="submit"
            name="mode"
            value="draft"
            variant="outline"
            className="h-11 px-4"
            disabled={pending}
          >
            Save draft
          </Button>
          <Button
            type="submit"
            name="mode"
            value="submit"
            className="h-11 px-4"
            disabled={pending}
          >
            Submit for scoring
          </Button>
        </div>
        {pending && (
          <p role="status" className="text-sm">
            {mode === "submit" ? "Submitting for scoring…" : "Saving your draft…"}
          </p>
        )}
        {!pending && state.notice && (
          <p role="status" className="text-sm">
            {state.notice}
          </p>
        )}
        {!pending && state.error && (
          <div className="grid gap-1">
            <p role="alert" className="text-destructive text-sm">
              {state.error}
            </p>
            {unanswered && (
              <a
                href={`#title-${unanswered.id}`}
                className="text-primary inline-flex min-h-11 w-fit items-center text-sm font-semibold underline"
              >
                Go to unanswered question: {unanswered.title}
              </a>
            )}
          </div>
        )}
      </Surface>
    </form>
  );
}
