import { Check, Clock3, Compass, Flag, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, ProgressBar, Surface } from "@/components/ui/surface";
import { demoSprint, summarizeSprint } from "./demo-sprint";

const summary = summarizeSprint(demoSprint.tasks);

export function DashboardOverview() {
  return (
    <>
      <section
        id="overview"
        tabIndex={-1}
        aria-labelledby="overview-title"
        className="scroll-mt-24"
      >
        <Badge>
          <Compass size={16} aria-hidden="true" />
          Demo data · Example student progress
        </Badge>
        <h1
          id="overview-title"
          className="text-ink mt-4 text-4xl font-bold tracking-[-0.045em] sm:text-5xl"
        >
          Career overview
        </h1>
        <p className="text-muted-foreground mt-3 max-w-2xl leading-7">
          Explore what a week of focused practice could look like for an aspiring
          frontend developer.
        </p>
        <div className="mt-6 grid items-stretch gap-5 xl:grid-cols-[1.3fr_1fr]">
          <div className="bg-forest relative isolate overflow-hidden rounded-2xl p-6 text-white sm:p-8">
            <div
              aria-hidden="true"
              className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,#3d805f_0%,transparent_68%)]"
            />
            <span className="bg-mint text-forest grid size-11 place-items-center rounded-xl">
              <Target size={23} aria-hidden="true" />
            </span>
            <p className="mt-5 text-sm font-semibold text-emerald-100">
              Example career goal
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
              {demoSprint.targetRole}
            </h2>
            <p className="mt-3 flex flex-wrap gap-x-2 gap-y-1 text-sm text-emerald-50">
              <span>{summary.total}-day Career Sprint</span>
              <span aria-hidden="true">·</span>
              <span>{demoSprint.dailyMinutes} min/day</span>
            </p>
          </div>
          <Surface className="flex flex-col items-start p-6 sm:p-8">
            <p className="text-primary flex items-center gap-2 text-sm font-bold">
              <Flag size={18} aria-hidden="true" />
              Next task
            </p>
            {summary.next ? (
              <>
                <h2 className="text-ink mt-3 text-2xl font-bold tracking-tight">
                  {summary.next.title}
                </h2>
                <p className="text-muted-foreground mt-2 leading-7">
                  {summary.next.description}
                </p>
                <Button asChild variant="outline" className="mt-5 h-11 px-4">
                  <a href={`#day-${summary.next.day}`}>
                    Find day {summary.next.day} in the journey
                  </a>
                </Button>
              </>
            ) : (
              <p className="text-muted-foreground mt-3">
                All example tasks are complete.
              </p>
            )}
          </Surface>
        </div>
      </section>

      <div className="mt-8 grid items-start gap-5 xl:grid-cols-[1.3fr_1fr]">
        <section
          id="career-journey"
          tabIndex={-1}
          aria-labelledby="journey-title"
          className="scroll-mt-24"
        >
          <Surface className="p-5 sm:p-7">
            <h2
              id="journey-title"
              className="text-ink text-2xl font-bold tracking-tight"
            >
              Career journey
            </h2>
            <p className="text-muted-foreground mt-1">
              Seven days of hands-on frontend practice.
            </p>
            <ol className="mt-5 grid gap-2">
              {demoSprint.tasks.map((task, index) => {
                const day = index + 1;
                const isNext = summary.next?.day === day;
                return (
                  <li
                    key={task.title}
                    id={`day-${day}`}
                    tabIndex={-1}
                    className="target:border-primary target:bg-mint/40 grid scroll-mt-24 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 rounded-xl border border-emerald-950/10 p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
                  >
                    <span
                      className={`grid size-9 place-items-center rounded-lg font-semibold ${task.completed ? "bg-mint text-forest" : "bg-canvas text-muted-foreground"}`}
                    >
                      {task.completed ? (
                        <Check size={18} aria-hidden="true" />
                      ) : (
                        <Compass size={18} aria-hidden="true" />
                      )}
                    </span>
                    <div>
                      <p className="text-ink font-semibold">
                        Day {day} · {task.title}
                      </p>
                      <p className="text-muted-foreground mt-1 text-sm">
                        {task.minutes} min
                      </p>
                    </div>
                    <Badge
                      className={`col-start-2 sm:col-start-auto sm:self-start ${task.completed || isNext ? "" : "bg-canvas text-muted-foreground"}`}
                    >
                      {task.completed ? "Completed" : isNext ? "Up next" : "Upcoming"}
                    </Badge>
                  </li>
                );
              })}
            </ol>
          </Surface>
        </section>
        <section
          id="progress"
          tabIndex={-1}
          aria-labelledby="progress-title"
          className="scroll-mt-24"
        >
          <Surface className="p-5 sm:p-7">
            <h2
              id="progress-title"
              className="text-ink text-2xl font-bold tracking-tight"
            >
              Sprint progress
            </h2>
            <p className="text-muted-foreground mt-1">
              Task completion for this example sprint.
            </p>
            <p className="text-ink mt-6 text-5xl leading-none font-bold tracking-tight">
              {summary.percent}%
            </p>
            <p className="text-muted-foreground mt-2 mb-4 font-semibold">
              {summary.completed} of {summary.total} tasks complete
            </p>
            <ProgressBar value={summary.percent} label="Example sprint completion" />
            <div className="text-muted-foreground mt-6 flex gap-3 border-t border-emerald-950/10 pt-5 text-sm leading-6">
              <Clock3
                className="text-primary mt-0.5 shrink-0"
                size={19}
                aria-hidden="true"
              />
              <p>
                {summary.total - summary.completed} example tasks remaining in this
                sprint.
              </p>
            </div>
          </Surface>
        </section>
      </div>
    </>
  );
}
