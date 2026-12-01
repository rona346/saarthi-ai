import type { BetterAuthOptions } from "better-auth";
import { authOptions } from "./options";

type AuthMail = { to: string; subject: string; text: string };

export function authEmailOptions(
  origin: string,
  deliver: (message: AuthMail) => Promise<void>,
) {
  function send(to: string, token: string, kind: "verify" | "reset") {
    const verify = kind === "verify";
    const url = new URL(verify ? "/verify-email" : "/reset-password", origin);
    url.hash = new URLSearchParams({ token }).toString();
    const subject = verify
      ? "Verify your Saarthi AI email"
      : "Reset your Saarthi AI password";
    const expiry = verify ? "1 hour" : "30 minutes";
    return deliver({
      to,
      subject,
      text: `${subject}\n\n${url.href}\n\nThis link expires in ${expiry}. If you did not request it, you can ignore this email.`,
    });
  }

  return {
    emailVerification: {
      expiresIn: 60 * 60,
      sendOnSignUp: true,
      sendOnSignIn: false,
      autoSignInAfterVerification: false,
      sendVerificationEmail: ({ user, token }) => send(user.email, token, "verify"),
    },
    emailAndPassword: {
      ...authOptions.emailAndPassword,
      sendResetPassword: ({ user, token }) => send(user.email, token, "reset"),
    },
  } satisfies Pick<BetterAuthOptions, "emailVerification" | "emailAndPassword">;
}
