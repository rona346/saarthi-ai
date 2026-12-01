import Link from "next/link";
import { Wordmark } from "@/components/brand/wordmark";
import { Surface } from "@/components/ui/surface";
import { AuthForm } from "./auth-form";

export function AuthPage({ mode }: { mode: "login" | "signup" }) {
  const signup = mode === "signup";
  return (
    <main className="bg-canvas flex min-h-dvh flex-col px-5 py-6 sm:px-8">
      <Wordmark />
      <Surface className="text-ink mx-auto my-auto w-full max-w-md p-6 sm:p-8">
        <h1 className="text-3xl font-bold tracking-tight">
          {signup ? "Create your Saarthi account" : "Sign in to Saarthi"}
        </h1>
        <p className="text-muted-foreground mt-2 mb-5 leading-7">
          {signup
            ? "Verify your email to finish setting up your account."
            : "Use your verified email and password."}
        </p>
        <AuthForm mode={mode} />
        <div className="mt-4 flex flex-wrap gap-4 text-sm">
          {!signup && (
            <Link
              href="/forgot-password"
              className="text-primary font-semibold underline"
            >
              Forgot password?
            </Link>
          )}
          <Link href="/verify-email" className="text-primary font-semibold underline">
            Resend verification email
          </Link>
        </div>
        <Link
          href="/demo"
          className="text-primary mt-4 inline-block text-sm font-semibold underline"
        >
          Explore the public demo
        </Link>
      </Surface>
    </main>
  );
}
