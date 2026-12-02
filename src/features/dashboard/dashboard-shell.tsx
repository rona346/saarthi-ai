import {
  ChartNoAxesColumnIncreasing,
  ClipboardList,
  House,
  LayoutDashboard,
  Route,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Wordmark } from "@/components/brand/wordmark";
import { DrawerLink, MobileDrawer } from "@/components/ui/mobile-drawer";
import { cn } from "@/lib/utils";

const demoItems = [
  { href: "#overview", label: "Overview", icon: LayoutDashboard },
  { href: "#career-journey", label: "Career Journey", icon: Route },
  { href: "#progress", label: "Progress", icon: ChartNoAxesColumnIncreasing },
];

const studentItems = [
  { href: "/dashboard#overview", label: "Overview", icon: LayoutDashboard },
  {
    href: "/dashboard#skill-evidence",
    label: "Skill evidence",
    icon: ChartNoAxesColumnIncreasing,
  },
  { href: "/dashboard/roadmap", label: "Career roadmap", icon: Route },
  { href: "/assessment", label: "Assessments", icon: ClipboardList },
  { href: "/account", label: "Student account", icon: UserRound },
];

function DashboardNav({ demo, mobile = false }: { demo: boolean; mobile?: boolean }) {
  const linkClass = cn(
    "flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold",
    mobile
      ? "hover:bg-canvas text-ink"
      : "text-emerald-50/90 hover:bg-white/10 focus-visible:outline-emerald-300",
  );

  return (
    <nav aria-label="Dashboard navigation" className="grid gap-1">
      {(demo ? demoItems : studentItems).map(({ href, label, icon: Icon }) => {
        const link = (
          <Link href={href} className={linkClass}>
            <Icon aria-hidden="true" size={19} />
            {label}
          </Link>
        );
        return mobile ? (
          <DrawerLink asChild key={href}>
            {link}
          </DrawerLink>
        ) : (
          <div key={href}>{link}</div>
        );
      })}
      {mobile && (
        <DrawerLink asChild>
          <Link href="/" className={linkClass}>
            <House aria-hidden="true" size={19} />
            Back to website
          </Link>
        </DrawerLink>
      )}
    </nav>
  );
}

export function DashboardShell({
  children,
  demo = false,
}: {
  children: ReactNode;
  demo?: boolean;
}) {
  return (
    <div className="bg-canvas min-h-dvh lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <a
        href="#overview"
        className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:rounded-md focus:bg-white focus:p-3"
      >
        Skip to dashboard
      </a>
      <aside className="bg-forest sticky top-0 hidden h-dvh flex-col p-5 text-white lg:flex">
        <div className="px-2 py-2">
          <Wordmark inverse />
        </div>
        <p className="mt-12 mb-3 px-3 text-sm font-semibold text-emerald-100/80">
          Student workspace
        </p>
        <DashboardNav demo={demo} />
        <Link
          href="/"
          className="mt-auto flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold text-emerald-50/90 hover:bg-white/10 focus-visible:outline-emerald-300"
        >
          <House aria-hidden="true" size={19} />
          Back to website
        </Link>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 border-b border-emerald-950/10 bg-white">
          <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8 lg:min-h-18">
            <div className="lg:hidden">
              <Wordmark />
            </div>
            <p className="text-ink hidden text-sm font-semibold lg:block">
              Student workspace
            </p>
            <div className="lg:hidden">
              <MobileDrawer label="Dashboard navigation">
                <DashboardNav demo={demo} mobile />
              </MobileDrawer>
            </div>
            <span className="text-primary hidden text-sm font-semibold lg:block">
              {demo ? "Dashboard demo" : "Student dashboard"}
            </span>
          </div>
        </header>
        <main className="mx-auto max-w-7xl px-5 pt-7 pb-14 sm:px-8 sm:pt-9">
          {children}
        </main>
      </div>
    </div>
  );
}
