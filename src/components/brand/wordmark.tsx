import { Compass } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

export function Wordmark({ inverse = false }: { inverse?: boolean }) {
  return (
    <Link
      href="/"
      aria-label="Saarthi AI home"
      className={cn(
        "inline-flex w-fit items-center gap-2.5 rounded-lg text-[1.25rem] font-bold tracking-tight",
        inverse
          ? "text-white outline-emerald-300 focus-visible:outline-emerald-300"
          : "text-ink",
      )}
    >
      <span
        className={cn(
          "grid size-9 place-items-center rounded-xl",
          inverse ? "bg-mint text-forest" : "bg-forest text-mint",
        )}
      >
        <Compass aria-hidden="true" size={21} strokeWidth={1.8} />
      </span>
      <span>
        Saarthi{" "}
        <span className={inverse ? "text-emerald-300" : "text-primary"}>AI</span>
      </span>
    </Link>
  );
}
