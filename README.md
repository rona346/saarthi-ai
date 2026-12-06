# Saarthi AI 2.0

**From Confusion to Career Confidence.**

Saarthi AI is an AI-first Career Operating System being built to help students
understand their capabilities, develop practical skills, and make informed career
progress. The product will be delivered incrementally, beginning with the Career
Sprint workflow.

## Current scope

**Milestones 1–4 are complete. Milestone 5 is formally closed for its approved
saved-roadmap engineering scope. Milestone 6 is formally closed for its approved
provider-disabled engineering scope.**

- **M1 — Engineering foundation.** Single Next.js application, strict TypeScript,
  and the shared design and testing foundation.
- **M2 — Premium UI foundation.** Public marketing site and responsive demo.
- **M3 — Student onboarding and assessment.** Student accounts, three-step
  onboarding, the Frontend Developer diagnostic, private results, and a protected
  dashboard. See the [accepted verification limitations](docs/milestone-3-closure.md#accepted-verification-limitations).
- **M4 — Career Intelligence Engine.** Five deterministic server-side modules
  use student evidence and the curated Career Role Catalog v1. See the
  [M4 closure report](docs/milestone-4-closure.md).
- **M5 — Personalized Career Roadmap.** Includes deterministic previews, private
  saved roadmaps and task progress, a versioned skill sequence, and adaptive
  revisions that require student confirmation. See the
  [M5 closure report](docs/milestone-5-closure.md).
- **First Roadmap Creation Flow.** This separate follow-up is implemented and
  locally verified. At `/dashboard/roadmap`, verified students without an active
  roadmap can preview a plan for their saved career goal and explicitly confirm
  to save the reviewed plan. Live rollout verification is pending.
- **M6 — AI Tutor & Practice Agent.** The protected Tutor workspace provides
  verified student context, English and Hinglish selection, curated practice,
  hints, and deterministic feedback. Live AI explanations remain disabled.
- **M7 — Progress Intelligence.** Formally closed with documented limitations for
  the verified offline engineering scope. The protected Progress page separates
  roadmap completion, assessment evidence, and self-reported confidence.
  Authenticated browser QA remains open.

**Next milestone: M8 — Integration, Security & Quality.** The kickoff is documented.
Implementation awaits approval.

### Career Intelligence Engine

| Module                             | What it does                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Student Profile Intelligence       | Loads the verified student's onboarding data and latest submitted diagnostic evidence.                 |
| Career Role Intelligence           | Defines five roles with curated skill priorities and source references.                                |
| Skill Gap Analysis                 | Distinguishes demonstrated skills, self-reports, practice priorities, and limited or missing evidence. |
| Career Suitability Analysis        | Explains role alignment using goals, interests, and the coverage of same-role diagnostic evidence.     |
| Explainable Career Recommendations | Preserves evidence and uncertainty while suggesting practice or evidence-gathering steps.              |

## Fresh-clone setup

### 1. Install dependencies

Use Git, Node.js 26 (validated with 26.13.0), and pnpm 11.25.0 as pinned in
`package.json`. From the cloned repository root, run:

```bash
pnpm install --frozen-lockfile
```

### 2. Configure the local environment

Copy `.env.example` to the ignored `.env.local` and fill in the values locally.

- Set `NEXT_PUBLIC_APP_URL` and `BETTER_AUTH_URL` to the local app origin.
  Generate a private `BETTER_AUTH_SECRET` with at least 32 characters.
- Set `DATABASE_URL` to the app's PostgreSQL connection and
  `DATABASE_MIGRATION_URL` to the direct connection for approved migrations.
  An isolated PostgreSQL database with TLS is required for the authenticated app.
  The app validates the database URL for `sslmode=require`, `verify-ca`, or
  `verify-full`. On Neon, use the pooled connection for the app and the direct
  connection for migrations. Keep TLS enabled on both connections and confirm
  they point to the same intended database.
- Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM`
  for verification and password recovery. Keep credentials in the ignored file.

### 3. Apply migrations to a fresh database

For a **new, isolated database**, provision an empty `public` schema. Use a
direct connection whose database role can create the application tables and
Drizzle journal. Verify the server or provider endpoint and database name
against the intended fresh target before continuing.

For an **existing development database**, skip the fresh setup below. If the
four migrations are already recorded in its Drizzle journal, go to step 4.
If its schema or journal differs, have the database owner review the target,
applied history, and pending migrations before any changes.

The repository's `drizzle.config.ts` is credential-free and supports offline
generation and checks. To apply the **existing** SQL on a fresh database, use
the installed Drizzle Node PostgreSQL migrator. Run the following from the
repository root in a shell without a pre-existing `DATABASE_MIGRATION_URL`
override. Node gives an exported variable precedence over `.env.local`.
Replace only `REPLACE_WITH_FRESH_DATABASE_NAME` with the name you verified.

```bash
node --env-file=.env.local --input-type=module -e '
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

const expectedDatabase = "REPLACE_WITH_FRESH_DATABASE_NAME";
const connectionString = process.env.DATABASE_MIGRATION_URL;
if (expectedDatabase.startsWith("REPLACE_WITH_") || !connectionString) {
  throw new Error("Set the verified fresh database name and direct connection.");
}

const pool = new pg.Pool({
  connectionString,
  connectionTimeoutMillis: 12000,
  enableChannelBinding: true,
});
try {
  const { rows: [target] } = await pool.query(
    `SELECT current_database() AS database_name, current_schema() AS schema_name,
       EXISTS (
         SELECT 1 FROM pg_catalog.pg_class c
         JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = $1
       ) AS has_public_objects,
       EXISTS (
         SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = $2
       ) AS has_drizzle_schema`,
    ["public", "drizzle"],
  );
  if (target.database_name !== expectedDatabase || target.schema_name !== "public" ||
      target.has_public_objects || target.has_drizzle_schema) {
    throw new Error("Fresh database preflight failed.");
  }
  await migrate(drizzle({ client: pool }), { migrationsFolder: "./drizzle" });
  const { rows: [journal] } = await pool.query(
    "SELECT count(*)::int AS applied FROM drizzle.__drizzle_migrations",
  );
  if (journal.applied !== 4) throw new Error("Unexpected migration journal count.");
  console.log("Verified four migration journal entries.");
} catch {
  console.error("Migration setup stopped. Check the target, schema, and journal before retrying.");
  process.exitCode = 1;
} finally {
  await pool.end();
}
'
```

The migrator reads `drizzle/meta/_journal.json` and applies
`0000_identity`, `0001_student_onboarding`, `0002_frontend_diagnostic`, and
`0003_roadmap_persistence` in order. If setup stops, review the database state
before retrying. The migrator creates the journal schema and table before the
migration transaction.

### 4. Start the development server

Run `pnpm dev` and visit `http://localhost:3000`. The public demo is at `/demo`,
and the authenticated student dashboard is at `/dashboard`.

To start, resume or grade the live `frontend-v1` diagnostic, provision the
[private diagnostic artifact](docs/diagnostic-deployment.md). The public test
suite uses synthetic assessment data.

## Quality commands

```bash
pnpm lint
pnpm format:check
pnpm test
pnpm exec tsc --noEmit --incremental false
pnpm db:check
pnpm build
```

## Documentation

- [Architecture](docs/architecture.md)
- [Milestone 3 closure and QA evidence](docs/milestone-3-closure.md)
- [Milestone 4 closure and QA evidence](docs/milestone-4-closure.md)
- [Milestone 5 closure and QA evidence](docs/milestone-5-closure.md)
- [Milestone 6 closure and QA evidence](docs/milestone-6-architecture-proposal.md#formal-closure)
- [Milestone 7 closure and QA evidence](docs/milestone-7-closure.md)
- [Milestone 8 kickoff and proposed execution phases](docs/milestone-8-kickoff.md)
- [Private diagnostic deployment](docs/diagnostic-deployment.md)
- [Design system](docs/design-system.md)
- [Architecture decisions](docs/decisions/0001-single-nextjs-application.md)
