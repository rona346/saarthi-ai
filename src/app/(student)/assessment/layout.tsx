import Link from "next/link";
import { Wordmark } from "@/components/brand/wordmark";

export default function AssessmentLayout({ children }: LayoutProps<"/assessment">) {
  return (
    <main className="bg-canvas text-ink min-h-dvh px-5 py-6 sm:px-8">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4">
        <Wordmark />
        <nav
          aria-label="Student workspace"
          className="flex flex-wrap gap-4 text-sm font-medium"
        >
          <Link href="/dashboard" className="hover:underline">
            Dashboard
          </Link>
          <Link href="/account" className="hover:underline">
            Student account
          </Link>
          <Link href="/assessment" className="hover:underline">
            Assessment history
          </Link>
        </nav>
      </div>
      <div className="mx-auto mt-8 grid w-full max-w-3xl gap-5 pb-8">{children}</div>
    </main>
  );
}
