"use client";

import { Eye, EyeOff } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";

const inputClass =
  "border-input text-ink w-full rounded-lg border bg-white px-3 py-2.5";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const signInInFlight = useRef(false);
  const signup = mode === "signup";
  const emailId = signup ? "email" : "sign-in-email";
  const passwordId = signup ? "password" : "sign-in-password";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!signup) {
      if (signInInFlight.current) return;
      signInInFlight.current = true;
    }
    const form = event.currentTarget;
    setPending(true);
    setNotice("");
    setError("");
    try {
      const data = new FormData(form);
      const response = await fetch(
        signup ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(Object.fromEntries(data)),
        },
      );
      if (response.ok) {
        form.reset();
        setShowPassword(false);
        if (signup) {
          setNotice(
            "If registration can proceed, check your inbox for a verification link before signing in.",
          );
        } else {
          router.replace("/account");
          router.refresh();
        }
        return;
      }
      const body: { message?: string } | null = await response.json().catch(() => null);
      if (signup) {
        setError(body?.message ?? "Authentication is temporarily unavailable.");
      } else if (
        response.status === 403 &&
        body?.message === "Verify your email before signing in."
      ) {
        setError(
          "Verify your email before signing in. Check your inbox or use the resend link below.",
        );
      } else if (response.status === 401) {
        setError("Email or password is incorrect. Check your details and try again.");
      } else if (response.status === 429) {
        setError("Too many attempts. Wait a moment and try again.");
      } else if (response.status === 400) {
        setError("Check your email and password and try again.");
      } else {
        setError("Sign-in is temporarily unavailable. Please try again.");
      }
    } catch {
      setError("Could not reach Saarthi. Check your connection and try again.");
    } finally {
      signInInFlight.current = false;
      setPending(false);
    }
  }

  return (
    <>
      <form method="post" onSubmit={submit} className="grid gap-4" aria-busy={pending}>
        {signup && (
          <div className="grid gap-1.5">
            <label htmlFor="name" className="font-semibold">
              Name
            </label>
            <input
              id="name"
              name="name"
              autoComplete="name"
              maxLength={100}
              required
              className={inputClass}
            />
          </div>
        )}
        <div className="grid gap-1.5">
          <label htmlFor={emailId} className="font-semibold">
            Email
          </label>
          <input
            id={emailId}
            name="email"
            type="email"
            autoComplete="email"
            placeholder={signup ? undefined : "Enter your email address"}
            maxLength={254}
            required
            className={inputClass}
          />
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={passwordId} className="font-semibold">
            Password
          </label>
          <div className="relative">
            <input
              id={passwordId}
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete={signup ? "new-password" : "current-password"}
              placeholder={signup ? undefined : "Enter your password"}
              minLength={signup ? 12 : undefined}
              maxLength={128}
              aria-describedby={signup ? "password-hint" : undefined}
              required
              className={`${inputClass} pe-12`}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-controls={passwordId}
              onClick={() => setShowPassword((visible) => !visible)}
              className="text-muted-foreground absolute end-1 top-1/2 size-10 -translate-y-1/2"
            >
              {showPassword ? (
                <EyeOff aria-hidden="true" />
              ) : (
                <Eye aria-hidden="true" />
              )}
            </Button>
          </div>
          {signup && (
            <p id="password-hint" className="text-muted-foreground text-sm">
              Use at least 12 characters.
            </p>
          )}
        </div>
        {error && (
          <p
            role="alert"
            className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800"
          >
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="bg-canvas text-ink rounded-lg px-3 py-2 text-sm">
            {notice}
          </p>
        )}
        <Button type="submit" disabled={pending} className="h-11">
          {pending
            ? signup
              ? "Please wait…"
              : "Signing in..."
            : signup
              ? "Create account"
              : "Sign in"}
        </Button>
      </form>
      {!signup && (
        <p role="status" className="sr-only">
          {pending ? "Signing in..." : ""}
        </p>
      )}
      <p className="text-muted-foreground mt-5 text-sm">
        {signup ? "Already have an account? " : "New to Saarthi? "}
        <Link
          href={signup ? "/login" : "/signup"}
          className="text-primary font-semibold underline"
        >
          {signup ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </>
  );
}
