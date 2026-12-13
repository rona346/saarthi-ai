"use client";

import { useState } from "react";
import { Badge, Surface } from "@/components/ui/surface";
import type { TutorWorkspaceChoice } from "@/server/tutor/context";
import { TutorExplanationForm, TutorPracticeForm } from "./tutor-forms";

const selectClass =
  "border-slate-500 bg-background text-ink focus-visible:ring-ring min-h-11 w-full rounded-xl border px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2";

export function TutorWorkspace({
  choices,
  practiceAvailable,
}: {
  choices: (TutorWorkspaceChoice & {
    offlineExamples: Record<"en" | "hinglish", string[]>;
    practiceSupported: boolean;
  })[];
  practiceAvailable: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [language, setLanguage] = useState<"en" | "hinglish">("en");
  const [question, setQuestion] = useState("");
  const selected = choices[index] ?? choices[0];
  if (!selected) {
    return (
      <Surface className="p-5 sm:p-6">
        <p role="status">
          No study topics are available for your current learning path.
        </p>
      </Surface>
    );
  }
  const selection = { target: selected.target, language };
  const topicKey = JSON.stringify(selected.target);
  const roadmapTasks = choices
    .map((choice, index) => ({ ...choice, index }))
    .filter(({ target }) => target.kind === "roadmap-task");

  return (
    <>
      <Surface className="grid min-w-0 gap-4 p-5 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="grid min-w-0 gap-2">
            <label htmlFor="tutor-topic" className="text-sm font-semibold">
              Study topic
            </label>
            <select
              id="tutor-topic"
              value={index}
              aria-describedby="tutor-topic-objective"
              onChange={(event) => setIndex(Number(event.target.value))}
              className={selectClass}
            >
              <optgroup label="Skills">
                {choices.map(
                  ({ target, context }, i) =>
                    target.kind === "skill" && (
                      <option key={target.skillSlug} value={i}>
                        {context.skillLabel}
                      </option>
                    ),
                )}
              </optgroup>
              {roadmapTasks.length > 0 && (
                <optgroup label="Active roadmap tasks">
                  {roadmapTasks.map(({ context, index }, taskIndex) => (
                    <option key={index} value={index}>
                      {context.skillLabel} · Task {taskIndex + 1}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
          <div className="grid gap-2">
            <label htmlFor="tutor-language" className="text-sm font-semibold">
              Tutor language
            </label>
            <select
              id="tutor-language"
              value={language}
              aria-describedby="tutor-language-help"
              onChange={(event) =>
                setLanguage(event.target.value === "hinglish" ? "hinglish" : "en")
              }
              className={selectClass}
            >
              <option value="en">English</option>
              <option value="hinglish">Hinglish</option>
            </select>
            <p id="tutor-language-help" className="text-muted-foreground text-sm">
              This applies to new answers and practice questions. An open practice
              question keeps its language.
            </p>
          </div>
        </div>
        <div className="grid justify-items-start gap-2" aria-live="polite">
          <Badge>
            {selected.context.basis === "saved-roadmap-task"
              ? "Saved roadmap"
              : "Saved career goal"}
          </Badge>
          <p className="font-semibold">Selected topic: {selected.context.skillLabel}</p>
          <p id="tutor-topic-objective" className="text-muted-foreground break-words">
            {selected.context.objective}
          </p>
        </div>
      </Surface>
      <div className="grid min-w-0 gap-5 xl:grid-cols-2">
        <TutorExplanationForm
          key={`${topicKey}:${language}`}
          selection={selection}
          examples={selected.offlineExamples[language]}
          question={question}
          onQuestionChange={setQuestion}
        />
        <TutorPracticeForm
          key={topicKey}
          selection={selection}
          topicLabel={selected.context.skillLabel}
          available={practiceAvailable}
          supported={selected.practiceSupported}
        />
      </div>
    </>
  );
}
