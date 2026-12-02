"use client";

import { useActionState, useEffect, useRef, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { completeRoadmapTask } from "./actions";

export function TaskCompletionForm({
  versionId,
  taskKey,
  objective,
  completed,
}: {
  versionId: string;
  taskKey: string;
  objective: string;
  completed: boolean;
}) {
  const [state, action, pending] = useActionState(completeRoadmapTask, {});
  const submitting = useRef(false);
  const saved = completed || state.completed;

  useEffect(() => {
    submitting.current = false;
  }, [state]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (saved || pending || submitting.current) {
      event.preventDefault();
      return;
    }
    submitting.current = true;
  }

  return (
    <form
      action={action}
      onSubmit={handleSubmit}
      className="grid justify-items-start gap-2"
    >
      <input type="hidden" name="versionId" value={versionId} />
      <input type="hidden" name="taskKey" value={taskKey} />
      <Button
        type="submit"
        variant="outline"
        className="h-11 px-4"
        disabled={pending || saved}
        aria-label={
          saved ? `Completed: ${objective}` : `Mark as complete: ${objective}`
        }
      >
        {pending ? "Saving…" : saved ? "Completed" : "Mark as complete"}
      </Button>
      <p role="status" className="text-muted-foreground text-sm empty:hidden">
        {pending ? "Saving completion…" : state.completed ? "Completion saved." : ""}
      </p>
      {!pending && !saved && state.error && (
        <p role="alert" className="text-destructive text-sm">
          {state.error}
        </p>
      )}
    </form>
  );
}
