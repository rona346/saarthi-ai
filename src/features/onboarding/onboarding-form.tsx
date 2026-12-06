"use client";

import Link from "next/link";
import { startTransition, useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import type { StudentOnboarding } from "@/server/onboarding/store";
import { saveOnboardingStep, type OnboardingFeedbackField } from "./actions";
import {
  academicStatusOptions,
  compatibleAcademicStatus,
  confidenceLevels,
  educationLevels,
  programOptions,
  type EducationLevel,
  type OnboardingStep,
} from "./choices";

const fieldClass =
  "border-input text-ink w-full rounded-lg border bg-white px-3 py-2.5";
const labelClass = "grid gap-1.5 font-semibold";

export function OnboardingForm({
  step,
  data,
}: {
  step: OnboardingStep;
  data: StudentOnboarding;
}) {
  const [state, submit, pending] = useActionState(saveOnboardingStep, {});
  const [educationLevel, setEducationLevel] = useState<EducationLevel | "">(
    data.profile?.educationLevel ?? "",
  );
  const [program, setProgram] = useState(data.profile?.program ?? "");
  const [academicStatus, setAcademicStatus] = useState(() =>
    compatibleAcademicStatus(
      educationLevel,
      program,
      data.profile?.academicStatus ?? "",
    ),
  );
  const options = programOptions(educationLevel, data.profile);
  const statuses = academicStatusOptions(educationLevel, program);
  const ratings = new Map(
    data.ratings.map((rating) => [rating.skillSlug, rating.confidence]),
  );

  function updateProgram(nextLevel: EducationLevel | "", nextProgram: string) {
    setProgram(nextProgram);
    setAcademicStatus((current) =>
      compatibleAcademicStatus(nextLevel, nextProgram, current),
    );
  }

  function feedbackProps(field: OnboardingFeedbackField) {
    const error = state.fieldErrors?.[field];
    return {
      "aria-invalid": error ? true : undefined,
      "aria-describedby": error ? `onboarding-error-${field}` : undefined,
    };
  }

  function feedback(field: OnboardingFeedbackField) {
    const error = state.fieldErrors?.[field];
    return (
      error && (
        <span
          id={`onboarding-error-${field}`}
          role="alert"
          className="text-destructive text-sm font-normal"
        >
          {error}
        </span>
      )
    );
  }

  return (
    <form
      action={submit}
      aria-busy={pending}
      className="mt-6 grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        const native = event.nativeEvent as SubmitEvent;
        const form = new FormData(event.currentTarget, native.submitter);
        startTransition(() => submit(form));
      }}
    >
      <input type="hidden" name="step" value={step} />
      {step === 1 && (
        <>
          <div className={labelClass}>
            <label htmlFor="onboarding-education-level">Education level</label>
            <select
              id="onboarding-education-level"
              className={fieldClass}
              name="educationLevel"
              {...feedbackProps("educationLevel")}
              required
              value={educationLevel}
              onChange={(event) => {
                const nextLevel =
                  educationLevels.find(
                    ([level]) => level === event.target.value,
                  )?.[0] ?? "";
                setEducationLevel(nextLevel);
                updateProgram(
                  nextLevel,
                  programOptions(nextLevel).includes(program) ? program : "",
                );
              }}
            >
              <option value="" disabled>
                Choose an education level
              </option>
              {educationLevels.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            {feedback("educationLevel")}
          </div>
          <div className={labelClass}>
            <label htmlFor="onboarding-program">Degree or program</label>
            {educationLevel === "other" ? (
              <input
                id="onboarding-program"
                className={fieldClass}
                name="program"
                {...feedbackProps("program")}
                required
                maxLength={120}
                placeholder="Enter your qualification"
                value={program}
                onChange={(event) => updateProgram(educationLevel, event.target.value)}
              />
            ) : (
              <select
                id="onboarding-program"
                className={fieldClass}
                name="program"
                {...feedbackProps("program")}
                required
                disabled={!educationLevel}
                value={program}
                onChange={(event) => updateProgram(educationLevel, event.target.value)}
              >
                <option value="" disabled>
                  {educationLevel
                    ? "Choose a degree or program"
                    : "Choose an education level first"}
                </option>
                {options.map((degree) => (
                  <option key={degree} value={degree}>
                    {degree}
                  </option>
                ))}
              </select>
            )}
            {feedback("program")}
          </div>
          <div className={labelClass}>
            <label htmlFor="onboarding-academic-status">
              Academic year or graduation status
            </label>
            <select
              id="onboarding-academic-status"
              className={fieldClass}
              name="academicStatus"
              {...feedbackProps("academicStatus")}
              required
              value={academicStatus}
              onChange={(event) => setAcademicStatus(event.target.value)}
            >
              <option value="" disabled>
                Choose your current status
              </option>
              {statuses.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            {feedback("academicStatus")}
          </div>
        </>
      )}
      {step === 2 && (
        <>
          <fieldset {...feedbackProps("interests")}>
            <legend className="font-semibold">
              Career interests{" "}
              <span className="text-muted-foreground font-normal">(optional)</span>
            </legend>
            <p className="text-muted-foreground mt-1 text-sm">
              Choose any roles you want to explore.
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {data.roles.map((role) => (
                <label
                  key={role.slug}
                  className="flex min-h-11 items-center gap-2 rounded-lg border px-3 py-2"
                >
                  <input
                    type="checkbox"
                    className="accent-primary size-4"
                    name="interests"
                    value={role.slug}
                    defaultChecked={data.interests.includes(role.slug)}
                  />
                  {role.label}
                </label>
              ))}
            </div>
            {feedback("interests")}
          </fieldset>
          <div className={labelClass}>
            <label htmlFor="onboarding-target-role">Target role</label>
            <select
              id="onboarding-target-role"
              name="targetRole"
              {...feedbackProps("targetRole")}
              required
              className={fieldClass}
              defaultValue={data.targetRole ?? ""}
            >
              <option value="" disabled>
                Choose one target role
              </option>
              {data.roles.map((role) => (
                <option key={role.slug} value={role.slug}>
                  {role.label}
                </option>
              ))}
            </select>
            {feedback("targetRole")}
          </div>
        </>
      )}
      {step === 3 && (
        <fieldset {...feedbackProps("ratings")}>
          <legend className="font-semibold">Self-reported confidence</legend>
          <p className="text-muted-foreground mt-1 text-sm">
            Rate only the skills you want to list. These ratings describe your own
            confidence.
          </p>
          {data.profile?.skillsSkipped && (
            <p className="text-muted-foreground mt-2 text-sm">
              You previously skipped this step.
            </p>
          )}
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {data.skills.map((skill) => (
              <label key={skill.slug} className={labelClass}>
                {skill.label}
                <select
                  name={`skill.${skill.slug}`}
                  className={fieldClass}
                  defaultValue={ratings.get(skill.slug) ?? ""}
                >
                  <option value="">Leave unrated</option>
                  {confidenceLevels.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {feedback("ratings")}
        </fieldset>
      )}
      {state.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          {state.error}
        </p>
      )}
      {pending && (
        <p role="status" className="text-muted-foreground text-sm">
          Saving this step…
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {step > 1 && (
          <Button asChild variant="outline" className="h-11 px-4">
            <Link href={`/onboarding?step=${step - 1}`}>Back</Link>
          </Button>
        )}
        <Button
          type="submit"
          name={step === 3 ? "mode" : undefined}
          value="rate"
          disabled={pending}
          className="h-11 px-4"
        >
          {pending ? "Saving…" : step === 3 ? "Save and finish" : "Save and continue"}
        </Button>
        {step === 3 && (
          <Button
            type="submit"
            name="mode"
            value="skip"
            variant="ghost"
            disabled={pending}
            className="h-11 px-4"
          >
            Skip for now
          </Button>
        )}
      </div>
    </form>
  );
}
