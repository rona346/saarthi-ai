import {
  BookOpen,
  Check,
  ChevronDown,
  ClipboardCheck,
  Clock3,
  Compass,
  FolderKanban,
  ListChecks,
  Map,
  Target,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge, Surface } from "@/components/ui/surface";
import { demoSprint, summarizeSprint } from "@/features/dashboard/demo-sprint";

const container = "mx-auto max-w-[90rem] px-5 sm:px-8 lg:px-14";
const sectionPadding = "py-12 sm:py-16 lg:py-18";
const title =
  "text-ink text-3xl leading-tight font-bold tracking-[-0.035em] sm:text-4xl lg:text-5xl";
const kicker = "text-primary mb-3 text-sm font-bold";
const copy = "text-muted-foreground text-base leading-7 sm:text-lg sm:leading-8";

const journey = [
  {
    icon: Target,
    name: "Choose a goal",
    description:
      "Pick a role you’re curious about and understand the skills it calls for.",
  },
  {
    icon: ClipboardCheck,
    name: "Assess your skills",
    description: "Use short exercises to see what you already know and where to focus.",
  },
  {
    icon: Map,
    name: "Get a sprint",
    description: "Turn the gaps that matter most into a seven-day practice plan.",
  },
  {
    icon: TrendingUp,
    name: "Practice and review",
    description:
      "Build something, reflect on your work, and decide what to practice next.",
  },
];

const features = [
  {
    icon: Compass,
    name: "Skill-gap insights",
    description:
      "See how your current skills line up with the role you want and which gaps to tackle first.",
  },
  {
    icon: ListChecks,
    name: "Personalized roadmaps",
    description: "Break a bigger goal into smaller tasks that fit around college.",
  },
  {
    icon: BookOpen,
    name: "Learning support",
    description:
      "Get beginner-friendly explanations and practice exercises when a topic is hard to understand.",
  },
  {
    icon: FolderKanban,
    name: "Guided projects",
    description:
      "Build work you can explain and show, with milestones that make it easier to get started.",
  },
];

const faq = [
  {
    question: "Who is Saarthi AI for?",
    answer:
      "Saarthi is being built for college and diploma students exploring career options, especially those with limited access to practical mentorship and industry exposure.",
  },
  {
    question: "What is a Career Sprint?",
    answer:
      "A Career Sprint is a seven-day practice plan for a target role. A day can include a learning objective, a short exercise, an effort estimate, and a way to tell whether you’ve completed the task.",
  },
  {
    question: "What can I try today?",
    answer:
      "The public dashboard lets you explore an example frontend development sprint and see its tasks, next step, and sample progress. You can open it without an account.",
  },
  {
    question: "Can I get a personalized plan or talk to a tutor today?",
    answer:
      "Personalized plans, assessments, and AI tutoring are planned capabilities. The current demo shows a sample sprint with fixed data and does not track your own activity.",
  },
];

function AboutSaarthi() {
  return (
    <section
      id="about"
      aria-labelledby="about-title"
      className="scroll-mt-8 border-b border-emerald-950/10 bg-white"
    >
      <div
        className={`${container} ${sectionPadding} grid items-start gap-7 lg:grid-cols-[1.15fr_1fr] lg:gap-14`}
      >
        <div>
          <p className={kicker}>About Saarthi AI</p>
          <h2 id="about-title" className={title}>
            College teaches the concepts. What should you practice next?
          </h2>
          <p className={`${copy} mt-4 max-w-2xl`}>
            Choosing a role, finding practical projects, and getting feedback can feel
            like separate problems. Saarthi is designed to connect them in a single
            plan, so students know what to work on and why it matters.
          </p>
        </div>
        <Surface className="bg-canvas p-5 sm:p-7">
          <h3 className="text-ink mb-3 text-lg font-bold">
            The questions Saarthi sets out to answer
          </h3>
          <ul className="divide-y divide-emerald-950/10">
            {[
              "Which role should I explore?",
              "What skills should I work on first?",
              "What can I build to show what I know?",
            ].map((question) => (
              <li key={question} className="text-ink flex items-start gap-3 py-3">
                <Check
                  aria-hidden="true"
                  size={19}
                  className="text-primary mt-0.5 shrink-0"
                />
                {question}
              </li>
            ))}
          </ul>
        </Surface>
      </div>
    </section>
  );
}

function StudentJourney() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="journey-title"
      className="bg-canvas scroll-mt-8 border-b border-emerald-950/10"
    >
      <div className={`${container} ${sectionPadding}`}>
        <p className={kicker}>How Saarthi works</p>
        <h2 id="journey-title" className={title}>
          From a career goal to a week of practice.
        </h2>
        <p className={`${copy} mt-3 max-w-2xl`}>
          Here’s the student journey we’re building, from your first career question to
          reviewing what you’ve learned.
        </p>
        <ol className="mt-8 grid gap-5 border-l border-emerald-800/25 pl-5 sm:grid-cols-2 sm:border-0 sm:pl-0 lg:grid-cols-4 lg:gap-7 lg:border-t lg:pt-6">
          {journey.map(({ icon: Icon, name, description }) => (
            <li key={name} className="min-w-0 py-1">
              <div className="bg-mint text-forest mb-3 grid size-11 place-items-center rounded-xl">
                <Icon size={22} aria-hidden="true" />
              </div>
              <h3 className="text-ink text-xl font-bold">{name}</h3>
              <p className="text-muted-foreground mt-2 leading-7">{description}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function CoreFeatures() {
  return (
    <section
      id="features"
      aria-labelledby="features-title"
      className="scroll-mt-8 bg-white"
    >
      <div
        className={`${container} ${sectionPadding} grid gap-7 lg:grid-cols-[0.8fr_1.4fr] lg:gap-12`}
      >
        <div>
          <p className={kicker}>Planned capabilities</p>
          <h2 id="features-title" className={title}>
            Know what to learn. Have something to show.
          </h2>
          <p className={`${copy} mt-4 max-w-md`}>
            The goal is to make practice easier to start and give you a clear way to
            show what you can do.
          </p>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2">
          {features.map(({ icon: Icon, name, description }) => (
            <li key={name}>
              <Surface className="h-full p-5 sm:p-6">
                <Icon aria-hidden="true" size={23} className="text-primary mb-3" />
                <h3 className="text-ink text-xl font-bold">{name}</h3>
                <p className="text-muted-foreground mt-2 leading-7">{description}</p>
              </Surface>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function CareerSprint() {
  const { next, total } = summarizeSprint(demoSprint.tasks);

  return (
    <section
      id="career-sprint"
      aria-labelledby="sprint-title"
      className="bg-forest scroll-mt-8 text-white"
    >
      <div
        className={`${container} ${sectionPadding} grid items-center gap-7 lg:grid-cols-[1fr_1fr] lg:gap-14`}
      >
        <div>
          <p className="mb-3 text-sm font-bold text-emerald-200">
            Career Sprint · Available as a demo
          </p>
          <h2
            id="sprint-title"
            className="text-3xl leading-tight font-bold tracking-[-0.035em] sm:text-4xl lg:text-5xl"
          >
            One role. {total} days of practice.
          </h2>
          <p className="mt-4 max-w-xl text-base leading-7 text-emerald-50/90 sm:text-lg sm:leading-8">
            Each day gives you a skill to work on, a task to try, and a way to check
            your work. Explore a sample sprint for a{" "}
            {demoSprint.targetRole.toLowerCase()} to see how the pieces fit.
          </p>
          <Button
            asChild
            className="mt-6 h-12 bg-emerald-300 px-5 text-base text-slate-950 hover:bg-emerald-200 focus-visible:outline-emerald-300"
          >
            <Link href="/dashboard#career-journey">
              View the example career journey
            </Link>
          </Button>
        </div>
        {next && (
          <Surface className="text-ink p-5 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Badge>Example · Day {next.day}</Badge>
              <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
                <Clock3 size={16} aria-hidden="true" />
                {next.minutes} minutes
              </p>
            </div>
            <h3 className="mt-4 text-2xl font-bold tracking-tight">{next.title}</h3>
            <dl className="mt-4 grid gap-3 border-t border-emerald-950/10 pt-4">
              {[
                ["Objective", "Make a layout adapt to the available screen width."],
                ["Practice", next.description],
                [
                  "Check your work",
                  "The card stays readable at both widths, with no clipped text or horizontal scrolling.",
                ],
              ].map(([label, description]) => (
                <div
                  key={label}
                  className="grid gap-0.5 sm:grid-cols-[8rem_1fr] sm:gap-3"
                >
                  <dt className="font-semibold">{label}</dt>
                  <dd className="text-muted-foreground leading-7">{description}</dd>
                </div>
              ))}
            </dl>
          </Surface>
        )}
      </div>
    </section>
  );
}

function FounderStory() {
  return (
    <section
      id="mission"
      aria-labelledby="mission-title"
      className="bg-canvas scroll-mt-8 border-b border-emerald-950/10"
    >
      <div
        className={`${container} ${sectionPadding} grid items-start gap-5 lg:grid-cols-[0.9fr_1fr] lg:gap-14`}
      >
        <div>
          <p className={kicker}>Founder story and mission</p>
          <h2 id="mission-title" className={title}>
            Every student deserves a mentor.
          </h2>
          <p className="text-ink mt-5 font-semibold">
            Ronak Gupta{" "}
            <span className="text-muted-foreground font-normal">
              · Founder, Saarthi AI
            </span>
          </p>
        </div>
        <div
          className={`${copy} max-w-2xl space-y-4 lg:border-l lg:border-emerald-950/15 lg:pl-8`}
        >
          <p>
            During his computer science engineering studies in Rajasthan, Ronak
            experienced limited access to practical mentorship and industry exposure.
            Learning modern tools and finding internships meant figuring out much of the
            path himself.
          </p>
          <p>
            As he built projects and spoke with students from different colleges and
            educational backgrounds, he began building Saarthi for students looking for
            a clearer path from college to meaningful work.
          </p>
        </div>
      </div>
    </section>
  );
}

function LandingFaq() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="scroll-mt-8 bg-white">
      <div
        className={`${container} ${sectionPadding} grid items-start gap-7 lg:grid-cols-[0.75fr_1.25fr] lg:gap-12`}
      >
        <div>
          <p className={kicker}>FAQ</p>
          <h2 id="faq-title" className={title}>
            Questions about Saarthi.
          </h2>
        </div>
        <div className="divide-y divide-emerald-950/10 rounded-2xl border border-emerald-950/10">
          {faq.map(({ question, answer }) => (
            <details key={question} className="group">
              <summary className="text-ink hover:bg-canvas flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-xl px-4 py-4 text-left font-semibold sm:px-6 [&::-webkit-details-marker]:hidden">
                {question}
                <ChevronDown
                  size={19}
                  aria-hidden="true"
                  className="text-primary shrink-0 group-open:rotate-180"
                />
              </summary>
              <p className="text-muted-foreground max-w-3xl px-4 pb-5 leading-7 sm:px-6">
                {answer}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function LandingSections() {
  return (
    <>
      <AboutSaarthi />
      <StudentJourney />
      <CoreFeatures />
      <CareerSprint />
      <FounderStory />
      <LandingFaq />
    </>
  );
}
