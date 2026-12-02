"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import type { InitialRoadmapSaveState } from "./actions";

export function InitialRoadmapForm({
  confirmAction,
}: {
  confirmAction: () => Promise<InitialRoadmapSaveState>;
}) {
  const [state, action, pending] = useActionState(confirmAction, { status: "idle" });
  const submitting = useRef(false);

  useEffect(() => {
    submitting.current = false;
  }, [state]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending || submitting.current) {
      event.preventDefault();
      return;
    }
    submitting.current = true;
  }

  if (state.status === "already-saved") {
    return (
      <div className="grid justify-items-start gap-2">
        <p role="status">You already have a saved roadmap.</p>
        <Button asChild variant="outline" className="h-11 px-4">
          <Link href="/dashboard/roadmap">Open saved roadmap</Link>
        </Button>
      </div>
    );
  }

  if (state.status === "stale") {
    return (
      <form
        method="get"
        action="/dashboard/roadmap"
        className="grid justify-items-start gap-2"
      >
        <input type="hidden" name="preview" value="first" />
        <p role="alert" className="text-destructive text-sm">
          This preview no longer matches your saved roadmap inputs. Review a fresh
          preview before saving.
        </p>
        <Button type="submit" variant="outline" className="h-11 px-4">
          Review a fresh preview
        </Button>
      </form>
    );
  }

  return (
    <form
      action={action}
      onSubmit={handleSubmit}
      className="grid justify-items-start gap-2"
    >
      <div className="flex flex-wrap gap-3">
        <Button type="submit" className="h-11 px-4" disabled={pending}>
          {pending ? "Saving roadmap…" : "Save my roadmap"}
        </Button>
        {!pending && (
          <Button asChild variant="outline" className="h-11 px-4">
            <Link href="/dashboard/roadmap">Back to roadmap</Link>
          </Button>
        )}
      </div>
      <p role="status" className="text-sm empty:sr-only">
        {pending ? "Saving the preview you reviewed…" : null}
      </p>
      {!pending && state.status === "failed" && (
        <p role="alert" className="text-destructive text-sm">
          We couldn’t confirm the save. Try again.
        </p>
      )}
    </form>
  );
}
