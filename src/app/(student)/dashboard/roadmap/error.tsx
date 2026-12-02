"use client";

import { Button } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";

export default function RoadmapError({ retry }: { retry: () => void }) {
  return (
    <Surface
      id="overview"
      tabIndex={-1}
      className="grid justify-items-start gap-3 p-5 sm:p-8"
    >
      <h1 className="text-xl font-semibold">Roadmap temporarily unavailable</h1>
      <p role="alert" className="text-muted-foreground">
        We couldn’t load your saved progress. Try again in a moment.
      </p>
      <Button type="button" variant="outline" className="h-11 px-4" onClick={retry}>
        Try again
      </Button>
    </Surface>
  );
}
