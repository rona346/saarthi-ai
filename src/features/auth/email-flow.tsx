"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";

const inputClass =
  "border-input text-ink w-full rounded-lg border bg-white px-3 py-2.5";

async function post(path: string, data: Record<string, string>) {
  const response = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const payload: { message?: string } | null = await response.json().catch(() => null);
  return {
    ok: response.ok,
    message: payload?.message ?? "Could not complete the request. Try again.",
  };
}

export function EmailFlow({ mode }: { mode: "verify" | "forgot" | "reset" }) {
  const token = useRef<string | null>(null);
  const [hasLink, setHasLink] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string }>();
  const verify = mode === "verify";
  const reset = mode === "reset";

  useEffect(() => {
    if (mode === "forgot") return;
    function readLink() {
      if (window.location.hash) {
        token.current = new URLSearchParams(window.location.hash.slice(1)).get("token");
        window.history.replaceState(window.history.state, "", window.location.pathname);
      }
      setHasLink(Boolean(token.current));
    }
    readLink();
    window.addEventListener("hashchange", readLink);
    return () => window.removeEventListener("hashchange", readLink);
  }, [mode]);

  async function submit(event: FormEvent<HTMLFormElement>, operation: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const email = String(values.get("email") ?? "");
    const newPassword = String(values.get("newPassword") ?? "");
    if (reset && newPassword !== values.get("confirmPassword")) {
      setFeedback({ ok: false, message: "Passwords do not match." });
      return;
    }
    setPending(true);
    setFeedback(undefined);
    try {
      const data: Record<string, string> =
        operation === "verify-email"
          ? { token: token.current ?? "" }
          : reset
            ? { token: token.current ?? "", newPassword }
            : { email };
      const result = await post(operation, data);
      setFeedback(result);
      if (result.ok) {
        token.current = null;
        form.reset();
      }
    } catch {
      setFeedback({
        ok: false,
        message: "Could not reach Saarthi. Check your connection and try again.",
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="bg-canvas flex min-h-dvh flex-col px-5 py-6 sm:px-8">
      <Wordmark />
      <Surface className="text-ink mx-auto my-auto w-full max-w-md p-6 sm:p-8">
        <h1 className="text-3xl font-bold tracking-tight">
          {verify
            ? "Verify your email"
            : reset
              ? "Choose a new password"
              : "Reset your password"}
        </h1>
        {verify && hasLink && !feedback?.ok && (
          <form
            method="post"
            onSubmit={(event) => submit(event, "verify-email")}
            className="mt-5"
            aria-busy={pending}
          >
            <Button type="submit" disabled={pending} className="h-11 px-4">
              {pending ? "Please wait…" : "Confirm email"}
            </Button>
          </form>
        )}
        {reset && hasLink && !feedback?.ok && (
          <form
            method="post"
            onSubmit={(event) => submit(event, "reset-password")}
            className="mt-5 grid gap-4"
            aria-busy={pending}
          >
            <label className="grid gap-1.5 font-semibold">
              New password
              <input
                name="newPassword"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
                className={inputClass}
              />
            </label>
            <label className="grid gap-1.5 font-semibold">
              Confirm password
              <input
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
                className={inputClass}
              />
            </label>
            <Button type="submit" disabled={pending} className="h-11">
              {pending ? "Please wait…" : "Update password"}
            </Button>
          </form>
        )}
        {reset && !feedback?.ok && (
          <p className="text-muted-foreground mt-4 text-sm">
            {hasLink === false
              ? "Open the link from your recovery email. "
              : "Use at least 12 characters. "}
            <Link href="/forgot-password" className="text-primary underline">
              Request a new link
            </Link>
          </p>
        )}
        {(mode === "forgot" || (verify && !feedback?.ok)) && (
          <form
            method="post"
            onSubmit={(event) =>
              submit(
                event,
                verify ? "send-verification-email" : "request-password-reset",
              )
            }
            className="mt-5 grid gap-4"
            aria-busy={pending}
          >
            <label className="grid gap-1.5 font-semibold">
              Email address
              <input
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                required
                className={inputClass}
              />
            </label>
            <Button
              type="submit"
              variant={hasLink ? "outline" : "default"}
              disabled={pending}
              className="h-11"
            >
              {pending
                ? "Please wait…"
                : verify
                  ? "Send a new verification link"
                  : "Send password reset link"}
            </Button>
          </form>
        )}
        {feedback && (
          <p
            role={feedback.ok ? "status" : "alert"}
            className={
              feedback.ok
                ? "bg-canvas mt-4 rounded-lg p-3 text-sm"
                : "mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800"
            }
          >
            {feedback.message}
          </p>
        )}
        <Link
          href="/login"
          className="text-primary mt-5 inline-block text-sm font-semibold underline"
        >
          Back to sign in
        </Link>
      </Surface>
    </main>
  );
}
