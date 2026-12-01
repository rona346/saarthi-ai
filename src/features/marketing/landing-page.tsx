import Link from "next/link";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";
import { DrawerLink, MobileDrawer } from "@/components/ui/mobile-drawer";
import { LandingHero } from "./landing-hero";
import { LandingSections } from "./landing-sections";

const links = [
  { href: "#about", text: "About" },
  { href: "#how-it-works", text: "How it works" },
  { href: "#features", text: "Features" },
  { href: "#career-sprint", text: "Career Sprint" },
  { href: "#mission", text: "Our mission" },
  { href: "#faq", text: "FAQ" },
] as const;

function LandingHeader() {
  return (
    <header className="border-b border-emerald-950/10 bg-white">
      <div className="mx-auto flex max-w-[90rem] items-center justify-between gap-5 px-5 py-3 sm:px-8 lg:px-14">
        <Wordmark />
        <nav
          aria-label="Main navigation"
          className="hidden min-h-12 items-center gap-5 lg:flex xl:gap-7"
        >
          {links.map(({ href, text }) => (
            <a
              key={href}
              href={href}
              className="hover:text-primary rounded text-sm font-semibold text-slate-700"
            >
              {text}
            </a>
          ))}
          <Link
            href="/login"
            className="hover:text-primary rounded text-sm font-semibold text-slate-700"
          >
            Sign in
          </Link>
          <Button asChild className="h-11 px-4">
            <Link href="/demo">Explore demo</Link>
          </Button>
        </nav>
        <div className="lg:hidden">
          <MobileDrawer label="Main navigation">
            <nav aria-label="Main navigation" className="grid gap-1">
              {links.map(({ href, text }) => (
                <DrawerLink asChild key={href}>
                  <a
                    href={href}
                    className="hover:bg-canvas rounded-xl px-4 py-3 font-semibold"
                  >
                    {text}
                  </a>
                </DrawerLink>
              ))}
              <DrawerLink asChild>
                <Link
                  href="/login"
                  className="hover:bg-canvas rounded-xl px-4 py-3 font-semibold"
                >
                  Sign in
                </Link>
              </DrawerLink>
              <DrawerLink asChild>
                <Link
                  href="/demo"
                  className="bg-primary mt-2 rounded-xl px-4 py-3 font-semibold text-white"
                >
                  Explore demo
                </Link>
              </DrawerLink>
            </nav>
          </MobileDrawer>
        </div>
      </div>
    </header>
  );
}

function LandingFooter() {
  return (
    <footer className="bg-slate-950 text-white">
      <div className="mx-auto max-w-[90rem] px-5 pt-12 pb-7 sm:px-8 lg:px-14">
        <div className="flex flex-wrap items-center justify-between gap-5 border-b border-white/15 pb-8">
          <div>
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              See a week of practice in action.
            </h2>
            <p className="mt-2 max-w-xl leading-7 text-slate-300">
              Open the student demo to see the full example sprint and how progress is
              presented.
            </p>
          </div>
          <Button
            asChild
            className="h-12 bg-emerald-300 px-5 text-base text-slate-950 hover:bg-emerald-200 focus-visible:outline-emerald-300"
          >
            <Link href="/demo">Explore demo dashboard</Link>
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-6 pt-7">
          <Wordmark inverse />
          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap gap-x-6 gap-y-3"
          >
            {links.map(({ href, text }) => (
              <a
                key={href}
                href={href}
                className="rounded text-sm font-semibold text-slate-300 hover:text-white focus-visible:outline-emerald-300"
              >
                {text}
              </a>
            ))}
          </nav>
        </div>
      </div>
    </footer>
  );
}

export function LandingPage() {
  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-[60] focus:rounded-md focus:bg-white focus:p-3"
      >
        Skip to content
      </a>
      <LandingHeader />
      <main id="main-content" tabIndex={-1}>
        <LandingHero />
        <LandingSections />
      </main>
      <LandingFooter />
    </>
  );
}
