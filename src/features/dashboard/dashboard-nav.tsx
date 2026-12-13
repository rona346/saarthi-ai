"use client";

import {
  ChartNoAxesColumnIncreasing,
  ClipboardList,
  Compass,
  House,
  LayoutDashboard,
  MessageCircleQuestion,
  Route,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { DrawerLink } from "@/components/ui/mobile-drawer";
import { cn } from "@/lib/utils";

type Item = {
  href: string;
  label: string;
  icon: LucideIcon;
  page?: string;
  matchNested?: boolean;
};

const demoItems: Item[] = [
  { href: "#overview", label: "Overview", icon: LayoutDashboard },
  { href: "#onboarding", label: "Onboarding", icon: UserRound },
  { href: "#assessment", label: "Assessment", icon: ClipboardList },
  { href: "#career-intelligence", label: "Career Intelligence", icon: Compass },
  { href: "#roadmap", label: "Roadmap", icon: Route },
  { href: "#tutor", label: "AI Tutor", icon: MessageCircleQuestion },
  { href: "#practice", label: "Practice", icon: ClipboardList },
  { href: "#progress", label: "Progress", icon: ChartNoAxesColumnIncreasing },
  { href: "#account", label: "Account", icon: UserRound },
];

const studentItems: Item[] = [
  {
    href: "/dashboard#overview",
    label: "Overview",
    icon: LayoutDashboard,
    page: "/dashboard",
  },
  {
    href: "/dashboard#skill-evidence",
    label: "Skill evidence",
    icon: ChartNoAxesColumnIncreasing,
  },
  {
    href: "/dashboard/progress",
    label: "My Learning Progress",
    icon: ChartNoAxesColumnIncreasing,
    page: "/dashboard/progress",
  },
  {
    href: "/dashboard/roadmap",
    label: "Career roadmap",
    icon: Route,
    page: "/dashboard/roadmap",
    matchNested: true,
  },
  {
    href: "/dashboard/tutor",
    label: "Tutor",
    icon: MessageCircleQuestion,
    page: "/dashboard/tutor",
  },
  {
    href: "/assessment",
    label: "Assessments",
    icon: ClipboardList,
    page: "/assessment",
    matchNested: true,
  },
  { href: "/account", label: "Student account", icon: UserRound, page: "/account" },
];

function currentLocation(item: Item, pathname?: string | null) {
  if (!pathname || !item.page) return undefined;
  if (pathname === item.page) return "page";
  if (item.matchNested && pathname.startsWith(`${item.page}/`)) return "location";
}

export function DashboardNavLinks({
  demo = false,
  mobile = false,
  pathname,
}: {
  demo?: boolean;
  mobile?: boolean;
  pathname?: string | null;
}) {
  const linkClass = cn(
    "flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold",
    mobile
      ? "hover:bg-canvas text-ink"
      : "text-emerald-50/90 hover:bg-white/10 focus-visible:outline-emerald-300",
  );

  return (
    <nav aria-label="Dashboard navigation" className="grid gap-1">
      {(demo ? demoItems : studentItems).map((item) => {
        const { href, label, icon: Icon } = item;
        const current = currentLocation(item, pathname);
        const link = (
          <Link
            href={href}
            aria-current={current}
            className={cn(
              linkClass,
              current && (mobile ? "bg-mint text-forest" : "bg-white/15 text-white"),
            )}
          >
            <Icon aria-hidden="true" size={19} className="shrink-0" />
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

export function StudentDashboardNav({ mobile }: { mobile: boolean }) {
  const pathname = usePathname();
  return <DashboardNavLinks pathname={pathname} mobile={mobile} />;
}
