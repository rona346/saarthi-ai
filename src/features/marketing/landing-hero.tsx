import { Check, Clock3, Compass, Route } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge, ProgressBar, Surface } from "@/components/ui/surface";
import { demoSprint, summarizeSprint } from "@/features/dashboard/demo-sprint";
import { cn } from "@/lib/utils";

function SprintPreview() {
  const { total, completed, percent, next } = summarizeSprint(demoSprint.tasks);

  return (
    <div className="relative mx-auto w-full max-w-2xl rounded-3xl border border-emerald-100/20 bg-white/5 p-3 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 px-2 pt-1 pb-4">
        <p className="flex items-center gap-2 font-semibold text-white">
          <Route aria-hidden="true" size={20} /> Career Sprint
        </p>
        <Badge>Example plan</Badge>
      </div>
      <Surface className="text-ink p-4 sm:p-6">
        <p className="text-muted-foreground text-sm font-semibold">Target role</p>
        <p className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
          {demoSprint.targetRole}
        </p>
        <div className="mt-5 grid grid-cols-7 gap-1.5 sm:gap-2" aria-hidden="true">
          {demoSprint.tasks.map((task, index) => (
            <span
              key={task.title}
              className={cn(
                "grid h-8 place-items-center rounded-md text-sm font-semibold sm:h-11 sm:rounded-lg",
                task.completed
                  ? "bg-primary text-white"
                  : next?.day === index + 1
                    ? "bg-mint text-forest"
                    : "bg-canvas text-muted-foreground",
              )}
            >
              {task.completed ? <Check size={16} /> : index + 1}
            </span>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm">
          <p className="text-muted-foreground">
            {completed} of {total} example tasks complete
          </p>
          <p className="text-primary font-bold">{percent}%</p>
        </div>
        <div className="mt-2">
          <ProgressBar value={percent} label="Example sprint progress" />
        </div>
      </Surface>
      {next && (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-slate-950/35 p-3 sm:p-4">
          <span className="bg-mint text-forest grid size-10 shrink-0 place-items-center rounded-xl">
            <Compass size={20} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm text-emerald-100">Next task · Day {next.day}</p>
            <p className="font-semibold text-white">{next.title}</p>
          </div>
          <p className="flex items-center gap-1.5 text-sm text-emerald-100">
            <Clock3 size={16} aria-hidden="true" /> {next.minutes} min
          </p>
        </div>
      )}
    </div>
  );
}

export function LandingHero() {
  return (
    <section
      aria-labelledby="hero-title"
      className="relative isolate overflow-hidden bg-slate-950 text-white"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_84%_46%,#144735_0%,transparent_62%)]"
      />
      <div
        aria-hidden="true"
        className="absolute inset-y-0 right-0 -z-10 w-2/3 bg-[linear-gradient(to_right,#ffffff0b_1px,transparent_1px),linear-gradient(to_bottom,#ffffff0b_1px,transparent_1px)] [mask-image:linear-gradient(to_right,transparent,black)] bg-[size:48px_48px]"
      />
      <div className="mx-auto grid max-w-[90rem] items-center gap-10 px-5 py-13 sm:px-8 sm:py-16 lg:grid-cols-[1.1fr_1fr] lg:gap-12 lg:px-14 lg:py-22">
        <div>
          <p className="mb-4 text-sm font-bold tracking-[0.12em] text-emerald-300 uppercase">
            Career guidance for students
          </p>
          <h1
            id="hero-title"
            className="max-w-[13ch] text-[clamp(2.6rem,5.1vw,5.35rem)] leading-[1.02] font-bold tracking-[-0.065em]"
          >
            From confusion to{" "}
            <span className="text-emerald-300">career confidence.</span>
          </h1>
          <p className="mt-5 max-w-lg text-lg leading-8 text-slate-300">
            Find a career direction, see which skills it takes, and get a feel for what
            a week of hands-on practice could look like.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Button
              asChild
              className="h-12 w-full bg-emerald-300 px-5 text-base text-slate-950 hover:bg-emerald-200 focus-visible:outline-emerald-300 sm:w-auto"
            >
              <Link href="/dashboard">Explore demo dashboard</Link>
            </Button>
            <Button
              asChild
              variant="outline"
              className="h-12 w-full border-white/30 bg-transparent px-5 text-base text-white hover:bg-white/10 hover:text-white focus-visible:outline-emerald-300 sm:w-auto"
            >
              <a href="#how-it-works">See the student journey</a>
            </Button>
          </div>
          <p className="mt-4 text-sm text-slate-300">
            Explore an example sprint without creating an account.
          </p>
        </div>
        <SprintPreview />
      </div>
    </section>
  );
}
