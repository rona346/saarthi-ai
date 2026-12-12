import "server-only";

import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { betterAuth } from "better-auth";
import { after } from "next/server";
import { getDatabase } from "../db/client";
import * as authSchema from "../db/schema/auth";
import { getAuthEnv } from "../env";
import { authOptions } from "./options";
import { authEmailOptions } from "./email-options";
import { deliverAuthEmail } from "./mail";

function createAuth() {
  const { BETTER_AUTH_URL, BETTER_AUTH_SECRET } = getAuthEnv();
  const origin = new URL(BETTER_AUTH_URL).origin;

  return betterAuth({
    ...authOptions,
    ...authEmailOptions(origin, deliverAuthEmail),
    baseURL: origin,
    secret: BETTER_AUTH_SECRET,
    advanced: {
      ...authOptions.advanced,
      backgroundTasks: { handler: (task) => after(() => task) },
    },
    database: drizzleAdapter(getDatabase(), {
      provider: "pg",
      schema: authSchema,
      transaction: true,
    }),
  });
}

let auth: ReturnType<typeof createAuth> | undefined;

export function getAuth() {
  return (auth ??= createAuth());
}
