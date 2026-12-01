import { randomBytes } from "node:crypto";
import { betterAuth } from "better-auth";
import { authOptions } from "./src/server/auth/options";

// Used only by the offline schema generator. This config has no database adapter.
export const auth = betterAuth({
  ...authOptions,
  baseURL: "http://localhost:3000",
  secret: randomBytes(32).toString("hex"),
});
