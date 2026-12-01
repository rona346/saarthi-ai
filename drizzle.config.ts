import { defineConfig } from "drizzle-kit";

// Intentionally credential-free. This config supports offline migration generation.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema/index.ts",
  out: "./drizzle",
});
