"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import type { AdaptationApplyState } from "./actions";

async function idle(): Promise<AdaptationApplyState> {
  return { status: "idle" };
}

export function RoadmapReviewAgain() {
  return (
    <form method="get" action="/dashboard/roadmap#roadmap-adaptation">
      <input type="hidden" name="review" value="updates" />
      <Button type="submit" variant="outline" className="h-11 px-4">
        Review again
      </Button>
    </form>
  );
}

export function RoadmapAdaptationForm({
  confirmAction,
}: {
  confirmAction?: () => Promise<AdaptationApplyState>;
}) {
  const [state, action, pending] = useActionState(confirmAction ?? idle, {
    status: "idle",
  });
  const submitting = useRef(false);
  const canConfirm =
    Boolean(confirmAction) && (state.status === "idle" || state.status === "failed");

  useEffect(() => {
    submitting.current = false;
  }, [state]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (!canConfirm || pending || submitting.current) {
      event.preventDefault();
      return;
    }
    submitting.current = true;
  }

  return (
    <div className="grid gap-2">
      {canConfirm && (
        <form action={action} onSubmit={handleSubmit} className="flex flex-wrap gap-3">
          <Button type="submit" className="h-11 px-4" disabled={pending}>
            {pending ? "Applying revision…" : "Apply revision"}
          </Button>
          {!pending && (
            <Button asChild variant="outline" className="h-11 px-4">
              <Link href="/dashboard/roadmap#roadmap-adaptation">
                Keep current roadmap
              </Link>
            </Button>
          )}
        </form>
      )}
      <p role="status" className="text-sm empty:sr-only">
        {pending
          ? "Saving your reviewed revision…"
          : state.status === "saved"
            ? `Roadmap updated. ${state.role} · Revision ${state.revision}.`
            : null}
      </p>
      {state.status === "stale" && (
        <div className="grid justify-items-start gap-2">
          <p role="alert" className="text-destructive text-sm">
            Your roadmap, career goal, evidence, or saved progress changed. Review the
            latest proposal before applying.
          </p>
          <RoadmapReviewAgain />
        </div>
      )}
      {!pending && state.status === "failed" && (
        <p role="alert" className="text-destructive text-sm">
          We couldn’t confirm that the revision was saved. Try again or review your
          current roadmap.
        </p>
      )}
    </div>
  );
}
