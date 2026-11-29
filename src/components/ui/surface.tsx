import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Surface({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      {...props}
      className={cn(
        "bg-card shadow-panel rounded-2xl border border-emerald-950/10",
        className,
      )}
    />
  );
}

export function Badge({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      {...props}
      className={cn(
        "bg-mint inline-flex w-fit items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold text-emerald-950",
        className,
      )}
    />
  );
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      className="h-2.5 overflow-hidden rounded-full bg-emerald-950/10"
    >
      <div className="bg-primary h-full rounded-full" style={{ width: `${value}%` }} />
    </div>
  );
}
