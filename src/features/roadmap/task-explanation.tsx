"use client";

import { Collapsible } from "radix-ui";

export function RoadmapTaskExplanation({
  roleRationale,
  evidenceReason,
  showMarker = false,
}: {
  roleRationale: string;
  evidenceReason: string;
  showMarker?: boolean;
}) {
  return (
    <Collapsible.Root className="text-muted-foreground text-sm">
      <Collapsible.Trigger className="group text-primary focus-visible:outline-ring flex min-h-11 w-fit cursor-pointer items-center gap-1 rounded-sm font-semibold underline focus-visible:outline-2">
        {showMarker && (
          <span aria-hidden="true" className="group-data-[state=open]:rotate-90">
            ▸
          </span>
        )}
        Why this task?
      </Collapsible.Trigger>
      <Collapsible.Content>
        <p className="mb-1 wrap-break-word">{roleRationale}</p>
        <p className="wrap-break-word">{evidenceReason}</p>
      </Collapsible.Content>
    </Collapsible.Root>
  );
}
