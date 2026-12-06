# M6 — AI Tutor & Practice Agent architecture proposal

**Status: Formally closed for the approved provider-disabled engineering scope.**
M1–M5 remain closed. **M7 — Progress Intelligence** is next. The names and order
of M7–M10 remain fixed. The original repository investigation used released
baseline `bd74ad6ccd991d3b7cee39dceb811a17af51252a`.

## Formal closure

The verified scope covers guided study and deterministic practice in the
protected student workspace. Full live-AI production readiness remains outside
this closure.

| Phase                                                 | Acceptance result                                 | Evidence                                                                                                                                                                                              |
| ----------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Contracts and read-only Student Context            | **PASS**                                          | Bounded contracts and verified-session ownership restrict context to eligible skills or active saved tasks. The resolver uses read-only student data.                                                 |
| 2. Deterministic Practice Engine                      | **PASS**                                          | Authenticated Edge QA produced four labelled choices, expanded the optional hint, and returned deterministic feedback. Tests cover signed-ticket validation and grading.                              |
| 3. AI Provider Integration, Prompts and Cost Controls | **PASS** for the offline scope                    | Server-only adapters, bounded requests, deadlines, response validation, and safe failures have offline coverage. `TUTOR_ENABLED=false` keeps live explanations disabled.                              |
| 4. Protected Tutor Workspace                          | **PASS** for the verified browser scope           | The authenticated workspace and navigation worked in Edge. Study topic and English/Hinglish selection were verified. Enter expanded the Roadmap task disclosure and Space collapsed it.               |
| 5. Integration QA and Release Readiness               | **PARTIAL**, with documented limitations accepted | Broader verification passed 230 tests across 15 files. Focused verification passed 32 tests across 4 files. TypeScript, ESLint with zero warnings, Prettier, and the Webpack production build passed. |

### Accepted limitations and deferred work

- One authenticated practice submission remained pending for more than 40 seconds.
  A later authenticated run rendered four choices in 4.36 seconds. The cause
  remains unknown and no fix is claimed. The final diagnostic attempted zero
  submissions because browser debugging was unavailable and Next.js Request
  Insights was disabled.
- Saved-roadmap revision and task-completion browser QA remain pending an
  approved write or a suitable existing fixture.
- Narrow-window and keyboard checks covered the interactions exercised in Edge.
  Full handset and screen-reader QA remain pending.
- Live AI explanations remain disabled with `TUTOR_ENABLED=false`. Shared quotas,
  cross-instance deduplication, and provider privacy approval remain gates before
  enabling live provider traffic.

## Task 3 provider integration

This implementation uses server-only OpenRouter Chat Completions and Gemini
`generateContent` adapters behind one provider interface. OpenAI remains a
future adapter. The application entry point has no real transport wired. A
valid key or `TUTOR_ENABLED=true` alone cannot enable live requests.

- Set `TUTOR_PRIMARY_PROVIDER` to `openrouter` or `gemini` and optionally set
  `TUTOR_SECONDARY_PROVIDER` to the other provider. Each provider uses its own
  `*_API_KEY` and `*_MODEL`. Use a model that supports structured JSON output.
  The OpenRouter adapter accepts named models, the exact `openrouter/free`
  alias, and the exact `baidu/ernie-5.5-flash-preview:free` ID. It rejects other
  `openrouter/*` aliases and other `:free` suffixes. Upstream fallbacks remain
  disabled.
  [OpenRouter structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs)
  · [OpenRouter routing](https://openrouter.ai/docs/guides/routing/provider-selection)
  · [Gemini API reference](https://ai.google.dev/api/generate-content)
- With `TUTOR_PRIMARY_PROVIDER=openrouter` and either approved free model,
  leave `TUTOR_SECONDARY_PROVIDER` unset or empty. A configured secondary
  invalidates the configuration, even if the primary key is missing or invalid.
  The Free Router returned schema-valid synthetic responses with strict JSON
  Schema, `max_completion_tokens`, `require_parameters: true`, and
  `data_collection: "deny"`. A direct ERNIE request returned HTTP 200 headers,
  but its body did not complete within the deadline. Full-response compatibility
  for the direct route remains unverified. If no eligible free endpoint serves
  a request, the app returns a safe error without a retry or paid fallback.
  [OpenRouter Free Router](https://openrouter.ai/openrouter/free)
- The secondary can be selected only before dispatch, if the primary has a
  missing or invalid key or model in local config. After dispatch there are no
  retries, including for HTTP errors, throttles, refusals, malformed output,
  and uncertain delivery. Timeouts use the existing public `provider-timeout`
  error, and interruptions use `provider-unavailable`. A bounded five-minute
  request-ID claim suppresses local duplicates, including after timeouts. It is
  scoped to one service instance.
- The default provider deadline is 12 seconds and includes the response body.
  Input admission uses serialized UTF-8 bytes plus protocol margin as a
  conservative token estimate. The defaults are 2,000 estimated input tokens,
  450 requested output tokens, and a 24 KiB response-body ceiling. The estimate
  is not a provider tokenizer or a spend ceiling.
- The isolated service can accept a server-only diagnostic callback. It receives
  the configured provider and model, an error category, an HTTP status when
  available, and a bounded retry delay. With a callback, OpenRouter 429 bodies
  can also supply allowlisted source, provider, error type, and status hints
  within the same deadline and byte limit. These are provider-reported hints.
  Missing or unrecognized values leave attribution unknown. A stalled 429
  body preserves the known status and retry delay. Raw bodies, prompts,
  credentials, and student data are excluded. The runtime has no diagnostic
  sink configured, and diagnostics are outside the public Tutor response.
- These adapters use stateless generation calls and omit unsupported
  `store` fields. Stateless calls and routing preferences do not establish
  zero retention. Provider privacy settings, notice and retention review,
  approved model settings and spend ceilings, and an atomic shared quota and
  deduplication mechanism are required before enabling real traffic.

The sections below describe the original architecture proposal. The provider
and fallback choices above apply to the Task 3 implementation.

## Verified existing implementation

| Area                       | Repository evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity and authorization | `src/server/auth/session.ts` exports `getVerifiedStudent()` and `requireVerifiedStudent()`. They read the Better Auth session from request headers, disable session refresh and cookie-cache use for the read, and require a verified email. The latter redirects to `/login`. `src/server/auth/index.ts` configures the Drizzle adapter.                                                                                                                                                                                                                                                                                                                                                                                                               |
| Student context            | `src/server/onboarding/store.ts` exposes owner-filtered `readStudentOnboardingInputs()`. `src/server/career-intelligence/student-profile.ts` exposes `getStudentIntelligenceProfile()`, which derives the owner from the verified session and reads onboarding and diagnostic aggregates in a read-only, repeatable-read transaction. Self-reported confidence and diagnostic results have distinct sources. `readLatestSubmittedAssessmentEvidence()` in `src/server/assessment/store.ts` reads submitted evidence by owner.                                                                                                                                                                                                                           |
| Roles, skills, and gaps    | `src/server/career-intelligence/role-catalog.ts` exports `careerRoleCatalogV1` and `getCareerRoleDefinition()`. `src/server/career-intelligence/skill-gap.ts` provides `analyzeSkillGapsForProfile()` and `getStudentSkillGapAnalysis()`. `getStudentCareerSuitability()` and `getStudentCareerRecommendations()` in the same folder generate deterministic analysis and next-skill suggestions. Missing evidence, limited samples, and cross-role results are handled explicitly in the recommendation flow.                                                                                                                                                                                                                                           |
| Saved roadmap              | `src/server/roadmap/persistence.ts` exposes `getStudentActiveRoadmap()` and `getStudentRoadmapVersion()`. They derive ownership from the verified session and return the saved preview and completion keys for the selected version. `roadmapPreviewSchema` in `src/server/roadmap/contract.ts` validates the role, versions, task identity, objectives, activities, criteria, and evidence provenance. `getStudentRoadmapPreview()` in `src/server/roadmap/preview.ts` generates a preview. The tutor can read a saved roadmap through persistence. It has no reason to invoke preview generation or a roadmap write service.                                                                                                                          |
| Persistence                | `src/server/db/client.ts` uses a server-only Drizzle client backed by a `pg` pool. `src/server/db/schema/index.ts` exports the auth, student, assessment, and roadmap schemas. `studentProfiles`, `assessmentAttempts`, `assessmentSkillEvidence`, `studentRoadmaps`, `roadmapVersions`, and `roadmapTaskCompletions` are already defined. Roadmap writes in `persistence.ts` use an owner profile lock, transactions, and uniqueness-backed retries. `drizzle.config.ts` is credential-free, and `drizzle/meta/_journal.json` ends at `0003_roadmap_persistence`.                                                                                                                                                                                      |
| Request and error patterns | `src/app/api/auth/[...all]/route.ts` delegates POST handling to `handleAuthPost()` in `src/server/auth/http.ts`. That handler checks origin and JSON media type, bounds the request body to 4 KiB, parses inputs with Zod, and returns safe messages with `Cache-Control: no-store`. `saveOnboardingStep()`, `saveDiagnostic()`, and the roadmap actions in `src/features/onboarding/actions.ts`, `src/features/assessment/actions.ts`, and `src/features/roadmap/actions.ts` verify sessions at the action boundary and return limited result states.                                                                                                                                                                                                  |
| Rate limits                | `authOptions.rateLimit.enabled` in `src/server/auth/options.ts` enables Better Auth rate limiting. `handleAuthPost()` maps auth throttles to a safe 429 response and forwards `Retry-After` when supplied. No shared quota service or paid-operation rate limiter was found. The assessment attempt limit governs the diagnostic flow.                                                                                                                                                                                                                                                                                                                                                                                                                  |
| AI and configuration       | `.env.example` has empty `OPENAI_API_KEY` and `OPENAI_MODEL` placeholders. `src/server/env.ts` and `src/server/env-validation.ts` implement server-side auth, database, and mail configuration with key-name-only errors. No AI SDK, model API call, provider factory, runtime AI environment validator, tutor tables, or tutor UI was found. `.gitignore` excludes environment files except the example and excludes the private diagnostic directory.                                                                                                                                                                                                                                                                                                 |
| Tests and UI               | `vitest.config.mts` runs Node tests under `src/**/*.test.ts`. `src/server/roadmap/persistence.test.ts` and `src/server/career-intelligence/career-intelligence.integration.test.ts` use disposable PGlite and mocked identity boundaries. `src/server/auth/http.test.ts` exercises request checks. `src/features/roadmap/task-completion-form.test.ts` exercises markup with `renderToStaticMarkup()`. `DashboardShell` and `studentItems` in `src/features/dashboard/dashboard-shell.tsx` provide desktop and mobile navigation. The shell layout at `src/app/(student)/dashboard/layout.tsx` does not enforce authentication by itself. Existing pages guard their reads. Shared components include `Surface`, `Badge`, `Button`, and `MobileDrawer`. |

`src/server/assessment/bank.ts` loads the private diagnostic artifact and defines
`publicQuestions()`. Its bank, scoring rules, answer keys, responses, and raw
feedback stay outside M6 prompts and practice fixtures.

**Evidence limits:** This is source inspection. It does not establish a deployed
provider configuration, model access, host capacity, current Neon migration
state, or live browser behavior. The checked-in test files establish which
patterns exist. The functional suite was not rerun for this proposal.

## Proposed design

### First release scope and boundaries

Ship a protected `/dashboard/tutor` workspace with two related paths:

1. **Ask for help.** A student chooses an eligible skill or a task in their
   active saved roadmap, then asks a bounded question. The tutor explains the
   concept at a beginner level, gives a small example, and suggests a next step.
   Offer simple English and Hinglish through explicit choices.
2. **Practice and get feedback.** Serve one question at a time from a small,
   independent, versioned set of skill-specific templates. Use vetted variants
   and deterministic grading. Give an optional hint before submission and
   constructive feedback afterward. This provides a complete learning loop
   while keeping the answer key and accuracy under application control. Treat
   model-generated questions and open-ended evaluation as potential later
   additions, subject to quality and cost evidence.

Initially enable only catalog skills with reviewed examples and practice
coverage. Show a support message for other skills. Keep history in page memory
for the current visit. The tutor can link a student back to a real roadmap task.
Practice performance stays separate from verified diagnostic evidence, career
suitability, roadmap completions, and adaptive roadmap inputs.

| Proposed module                                                | Responsibility                                                                                                                                                            |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/server/tutor/contract.ts`                                 | Zod request, public response, and provider-output validation.                                                                                                             |
| `src/server/tutor/context.ts`                                  | Verified ownership, eligible-skill lookup, saved task resolution, provenance, and a minimal tutor context.                                                                |
| `src/server/tutor/service.ts`                                  | One explicit dispatcher for approved operations. Coordinates validation, context, quotas, provider calls, and error mapping.                                              |
| `src/server/tutor/provider.ts` and `prompt.ts`                 | Server-only provider port and adapter, versioned instructions, bounded model inputs and outputs, and safe provider failure normalization.                                 |
| `src/server/tutor/practice.ts`                                 | Curated templates, variant selection, ticket validation, deterministic grading, and feedback.                                                                             |
| `src/features/tutor/` and `src/app/(student)/dashboard/tutor/` | Thin Server Actions, protected page, form components, and accessible loading, error, and result states. Add the student-only navigation entry after the feature is ready. |

Use the existing Server Action pattern for the first browser UI. Keep service
contracts independent of transport. If a separate HTTP client becomes necessary,
a same-origin JSON POST Route Handler can reuse them with explicit authentication,
body size and media-type checks, origin validation, and no-store responses. A
page visit or prefetched link must never trigger paid work.

### Request and response contract

Proposed public contract version `1`. Parse inputs before context retrieval,
reject unknown keys at every level, and use an explicit operation discriminator.
Validate identifier syntax at parse time and check catalog membership and current
eligibility on the server. Normalize and trim text, reject empty values, and
bound both text lengths and total UTF-8 bytes.

| Operation        | Exact proposed fields beyond `version: 1` and UUID `requestId`                     | Success payload                                                                                                                     |
| ---------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `explain`        | `target`, `language: "en" or "hinglish"`, `question` trimmed to 1–1,200 characters | `kind: "explanation"`, context basis, plain-text explanation, example, next step, and source label `"ai-generated"`.                |
| `start-practice` | `target`, `language`                                                               | `kind: "practice"`, context basis, prompt, exactly four distinct option IDs and labels, one hint, and an opaque expiring ticket.    |
| `grade-practice` | `ticket` (maximum 2,048 characters), `selectedOptionId` (bounded allowlist)        | `kind: "practice-feedback"`, outcome `"correct"` or `"needs-practice"`, explanation, next step, and source label `"practice-only"`. |

`target` is a strict union of `{ kind: "skill", skillSlug }` and
`{ kind: "roadmap-task", versionId, taskKey }`. Character limits for slugs, task
keys, option labels, hints, and output text are contract constants. A proposed
12 KiB request ceiling covers multibyte text plus transport metadata. Reject
client-supplied identity, role overrides, objectives, grades, model controls,
messages, rubrics, or raw conversation history.

Use a discriminated response envelope with `version`, `requestId`, and either a
validated payload or an application error code and safe message. Codes include
`invalid-input`, `unauthenticated`, `context-unavailable`, `stale-context`,
`unsupported-skill`, `invalid-practice-ticket`, `duplicate-request`,
`rate-limited`, `feature-unavailable`, `provider-timeout`,
`provider-unavailable`, and `content-unavailable`. Only rate limits carry a
bounded retry interval. Return the same unavailable result for foreign and
nonexistent resources so ownership cannot be inferred. Render strings as text.

### Student context and practice integrity

- Each page and action verifies the session independently. The server derives
  the owner and passes it only to trusted data access code. Client selectors
  express what the student wants to study.
- For a task selector, use the session-scoped active roadmap and require the
  submitted version and task key to match it. Fail closed on stale, archived,
  foreign, or missing selections. Task information may still be read through
  the existing historical page. Tutoring from a historical version is deferred.
- For a skill selector, require a catalog skill tied to the current saved goal
  or, for a currently valid active roadmap, one of its tasks. A student without
  an active roadmap can study an eligible skill from their saved goal. Without a
  supported goal, offer the existing career-goal selection route. If the saved
  goal and roadmap role differ, tell the student to review their roadmap before
  using roadmap context. Plan around the fact that current owner-scoped profile
  and roadmap services each have their own read snapshot. Cross-check the
  role/version before dispatch and treat teaching context as point-in-time. It
  never authorizes a write.
- The UI uses server-assigned context labels `saved-roadmap-task` and
  `saved-goal-skill`. The provider receives only the skill label, relevant
  curriculum objective, language, and the student's question. Keep diagnostic
  aggregates, confidence ratings, dates, and identity in the app. If a skill-gap
  cue is useful in the UI, show its existing limitation and source alongside it.
  Avoid turning missing evidence into a statement about student ability.
- Use a versioned server-only practice registry and a signed ticket containing a
  random attempt nonce, template/version, variant seed, and expiry. Bind it
  cryptographically to the current verified owner and selected context without
  placing the owner ID, answer, or rubric in the client-visible payload. Use a
  domain-specific signing key or a separately approved derivation from an
  existing server secret. Grade by reconstructing the exact question from the
  ticket and checking the selected option against the server-side key. Recheck
  eligibility on grade. A repeat can return the same formative result and
  creates no records or provider charges. Ticket loss or expiry requires a new
  question. Keep the question set and keys separate from the assessed diagnostic.

### Model integration, prompts, and output validation

Propose one server-only OpenAI Responses adapter behind a small `TutorProvider`
interface with an injected transport for tests. Use the existing environment
names `OPENAI_API_KEY` and `OPENAI_MODEL` with lazy, server-only validation and
a default-off `TUTOR_ENABLED` flag. Pin an approved model snapshot that supports
the chosen schema and language quality. Keep provider URL, model, and generation
limits server-controlled. A native server-side `fetch` adapter avoids a new
dependency. An SDK can be considered separately if operational needs justify it.
No key, provider network request, or environment check is needed to exercise a
fake adapter in tests. [Responses API reference](https://developers.openai.com/api/reference/resources/responses/methods/create)

Use versioned developer instructions for scope, language, pedagogy, and output
shape. Pass the student question and minimized context as bounded data. Treat
both stored text and user text as untrusted instructions. The model has no
tools, retrieval, network access, database access, code execution, or ability
to mutate state through the response. Decline requests for diagnostic keys,
private records, internal prompts, harmful instructions, or unrelated work.
Do not pass prior messages, student identifiers, arbitrary links, attachments,
or hidden assessment data. Add a preflight sensitive-text check and prompt the
student to remove credentials or personal data. Detection is best effort.

Use a provider-compatible strict JSON schema for completed responses, then
validate again with the app's strict Zod schema, including lengths and semantic
rules. The app supplies provenance, context labels, and any curated reference
links. Model output provides text only and cannot assert a skill score, mark a
task complete, or cite unsupported student facts. Render without raw HTML,
clickable model-provided URLs, or executable code. A refusal, incomplete reply,
invalid JSON, schema violation, or unacceptable content maps to a safe typed
state. Prefer a vetted static tip or offer deterministic practice when relevant,
clearly labelled as such. Avoid automatic retries with extra spend.
[Structured Outputs guide](https://developers.openai.com/api/docs/guides/structured-outputs)

### Cost, limits, and persistence

Proposed launch settings, subject to approval and measurement: at most one paid
call in flight per student, two paid calls per minute and ten per UTC day per
student, a separate app-wide daily token/cost ceiling, a conservative 2,000-token
input budget, a 450-token output cap, and a 12-second provider deadline. Confirm
input counting or a conservative bound for the approved model, including
multibyte Hinglish text and prompt/schema overhead. Enforce the provider output
cap and a total request deadline compatible with the host. Map throttles and
network failures to explicit safe states. The app should call the model at most
once per accepted request.

Before any real-student traffic, require an atomic, shared limiter. A small
Neon/Drizzle usage store fits the existing stack if approved in a separate
schema task. Reserve the worst-case token/cost estimate and concurrency slot
before dispatch. Use short transactions and release the database connection
before the provider call. Reconcile from returned usage or conservatively retain
the reservation when provider execution is uncertain. Use per-user and global
counters plus a unique `(owner, requestId)` claim with a keyed payload digest.
Handle repeat claims as a duplicate, in-flight, or conflict result without
another charge. A timed-out or crashed request should release its concurrency
slot after a bounded lease while its spend reservation remains conservative.
Use bounded retention for deduplication and operational metadata. Local process
counters can support fake or single-instance development checks. They do not
provide a distributed launch limit. Fail closed on unavailable quota storage or
disabled configuration. Set and monitor provider-side project controls as a
second layer after confirming what they enforce.

No transcript database is required for the first learning loop. In-page
interaction state is sufficient, and the deterministic practice ticket can be
stateless. The optional launch usage store would retain short-lived operational
metadata only: owner reference, request digest, operation, status, timestamps,
and token/cost counters. For future student history, first agree retention,
access, deletion, and purpose; then use a dedicated owner-scoped M6 table. Do
not repurpose assessment or roadmap tables. Any migration requires separate
authorization and review. None is needed for the contract and context task.

### Privacy, failure paths, and tests

Give students a brief notice before provider use and a reminder to leave
personal details out of questions. Do not log prompts, answers, cookies, keys,
or raw provider errors. Track only necessary operational metadata, such as
operation, safe error code, duration, and token counts. Use a dedicated API
project and a scoped key from deployment secrets. Disable provider response
storage where supported with `store: false`; verify provider retention and
student-data policy separately. That flag alone does not establish zero
retention. Avoid shared caches of student responses or private context.
[OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data)

| Test layer          | Acceptance coverage                                                                                                                                                                                                                                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit                | Strict request and response schemas, byte and character limits, catalogs and stale selections, minimized projections, safe fallback messages, English/Hinglish fixtures, deterministic variant and grade results, and ticket tamper, expiry, and replay checks.                                                                                                               |
| Service integration | Vitest with injected provider and PGlite fixtures for verified Student A and B, foreign IDs and tickets, absent profiles and roadmaps, changed saved goals, and active versus archived versions. Assert no call after failed auth, validation, context, or quota checks, and no change to diagnostic evidence or saved roadmaps on any path.                                  |
| Failure and cost    | Simulate refusal, invalid output, provider throttling, timeouts, missing key, partial usage, provider interruption after charging, duplicate requests, and quota-store failure. Test atomic reservations across independent PostgreSQL connections before enabling real traffic. PGlite tests alone cannot establish that contention behavior.                                |
| UI and release      | Verify pending and error states, duplicate submission suppression, keyboard and screen-reader labels, mobile layout, clear AI/practice labels, and public demo separation. Run the existing full unit/integration suite, TypeScript, ESLint, Prettier, and production build. Use synthetic data for an explicitly approved live provider smoke test and never expose its key. |

## Unresolved decisions and risks

- **MVP breadth.** Approve eligible skills, English/Hinglish support, the
  independent curated practice approach, and the initial absence of saved
  history. Model-authored materials can fabricate facts or ambiguous answers.
  Require a reviewed accuracy set and a separate decision before enabling them.
- **Provider and data.** Approve the provider, pinned model, hosting location
  assumptions, allowed payload, retention settings, and student notice before
  enabling real traffic. Project configuration and pricing are unverified.
- **Quota infrastructure.** Approve host topology, quota store, spend ceiling,
  and retention. A separate migration review is required if the approved
  shared limiter uses Neon. Rate-limit failures and timeouts must not turn into
  repeated paid calls.
- **Injection and privacy.** Prompt separation and output validation reduce
  risk. They cannot guarantee accuracy, catch every disclosure, or prevent
  all adversarial wording. Minimized context, no model tools, and no write
  permissions bound the consequences.
- **Version and coverage drift.** Roadmap and profile reads can see different
  moments. A changed role or task can require reselection. Limited diagnostic
  coverage remains limited, and passing practice never establishes readiness.

**Out of scope for M6:** Changes to M1–M5 behavior, diagnostic or readiness
scoring from model output, automated roadmap or profile writes, persistent
learning history and dashboards, open-ended AI grading, tool use, arbitrary code
execution, file uploads, browsing, vector retrieval, a separate backend, model
switching by clients, and autonomous background workflows.

## Implementation sequence and approval gate

1. **Contract and owned context boundary.** Implement request and result
   schemas, a minimized read-only context resolver, and offline tests.
2. **Deterministic practice.** Add separate vetted templates and signed ticket
   issue/grade tests. Verify public question payloads exclude grading material.
3. **Provider and operational controls.** Add fake-provider coverage first,
   then the approved adapter, prompt version, fallbacks and quota enforcement.
   Keep real calls disabled pending config, privacy review and cost controls.
4. **Protected tutor workspace.** Wire actions and UI, add a student-only
   navigation item, and verify offline learning paths and error states.
5. **Release QA.** Run regression, accessibility and privacy checks. Use only
   synthetic inputs for any approved provider smoke test. Confirm limiter
   contention, feature configuration and rollout gates.

**First task acceptance criteria:** Strict schemas accept only bounded,
supported requests and safe response variants. The context resolver derives
identity from a verified session and returns only eligible catalog or active
saved-task context. Tests cover signed-out/unverified sessions, foreign or
stale task selectors, changed saved goals, no-roadmap fallback, missing
or unsupported goals, and the absence of private fields in the context
projection. Tests demonstrate unchanged profile, diagnostic, and roadmap data.
This slice needs no provider traffic, UI, schema change, or new dependency.

**Likely files for the first task:** New `src/server/tutor/contract.ts`,
`src/server/tutor/contract.test.ts`, `src/server/tutor/context.ts`, and
`src/server/tutor/context.test.ts`. Existing auth, profile, catalog, and roadmap
services are read dependencies.

**Approval before implementation:** Confirm the first-release scope and narrower
contract/context slice, the supported skills and language choices, and the
rule for students without an active roadmap. Provider choice and data policy,
signing-key configuration, paid quotas and storage each need approval before
their respective implementation or activation. No M7–M10 changes are proposed.
