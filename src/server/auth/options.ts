import type { BetterAuthOptions } from "better-auth";

type AuthAdvancedOptions = NonNullable<BetterAuthOptions["advanced"]>;
type AuthBackgroundTasks = NonNullable<AuthAdvancedOptions["backgroundTasks"]>;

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
  advanced: { ipAddress: { ipAddressHeaders: ["x-real-ip"] } },
  logger: { disabled: true },
} satisfies BetterAuthOptions;

export function withAuthBackgroundTasks(
  backgroundTasks: AuthBackgroundTasks,
): AuthAdvancedOptions {
  return {
    ...authOptions.advanced,
    backgroundTasks,
  };
}
