import { Surface } from "@/components/ui/surface";

export default function ProgressLoading() {
  return (
    <Surface id="overview" tabIndex={-1} className="scroll-mt-24 p-5 sm:p-8">
      <p role="status">Loading your learning progress…</p>
    </Surface>
  );
}
