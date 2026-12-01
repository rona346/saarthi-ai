import { z } from "zod";

const postgresUrl = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return (
      ["postgres:", "postgresql:"].includes(url.protocol) &&
      url.hostname.length > 0 &&
      url.pathname.length > 1 &&
      ["require", "verify-ca", "verify-full"].includes(
        url.searchParams.get("sslmode") ?? "",
      )
    );
  } catch {
    return false;
  }
});

const appOrigin = z.string().refine((value) => {
  try {
    const url = new URL(value);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    return (
      (url.protocol === "https:" || (local && url.protocol === "http:")) &&
      !url.username &&
      !url.password &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
});

function readConfig<T>(
  schema: z.ZodType<T>,
  source: Record<string, string | undefined>,
) {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    throw new Error(
      `Missing or invalid server configuration: ${parsed.error.issues.map((issue) => issue.path.join(".")).join(", ")}`,
    );
  }
  return parsed.data;
}

export function validateDatabaseEnv(source: Record<string, string | undefined>) {
  return readConfig(z.object({ DATABASE_URL: postgresUrl }), source);
}

export function validateAuthEnv(source: Record<string, string | undefined>) {
  return readConfig(
    z.object({
      BETTER_AUTH_SECRET: z.string().refine((value) => value.trim().length >= 32),
      BETTER_AUTH_URL: appOrigin,
    }),
    source,
  );
}

const mailSchema = z.object({
  SMTP_HOST: z
    .string()
    .trim()
    .min(1)
    .regex(/^[a-z\d.-]+$/i),
  SMTP_PORT: z.enum(["465", "587", "2525"]).transform(Number),
  SMTP_USER: z.string().refine((value) => Boolean(value.trim())),
  SMTP_PASS: z.string().refine((value) => Boolean(value.trim())),
  EMAIL_FROM: z.email(),
});

export function validateMailEnv(source: Record<string, string | undefined>) {
  return readConfig(mailSchema, source);
}
