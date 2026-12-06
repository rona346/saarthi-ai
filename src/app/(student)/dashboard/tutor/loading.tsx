import { Surface } from "@/components/ui/surface";

export default function TutorLoading() {
  return (
    <Surface id="overview" tabIndex={-1} className="grid scroll-mt-24 gap-2 p-5 sm:p-8">
      <h1 className="text-ink text-3xl font-bold tracking-tight">Tutor</h1>
      <p role="status" className="text-muted-foreground">
        Loading your study topics…
      </p>
    </Surface>
  );
}
