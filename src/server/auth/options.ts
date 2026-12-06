import type { BetterAuthOptions } from "better-auth";

export const authOptions = {
  appName: "Saarthi AI",
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: 30 * 60,
    revokeSessionsOnPasswordReset: true,
  },
  verification: { storeIdentifier: "hashed" },
  session: { cookieCache: { enabled: false } },
  rateLimit: { enabled: true, storage: "database" },
  logger: { disabled: true },
} satisfies BetterAuthOptions;
