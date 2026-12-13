# M8 Phase 1 security ownership matrix

Repository source and disposable offline fixtures are the evidence for this
baseline. Browser, provider, and deployment checks remain open. See the
[M8 kickoff](milestone-8-kickoff.md) for the integration QA backlog.

## Session and authorization boundaries

[Session guard](../src/server/auth/session.ts) passes request headers to Better Auth
with session refresh and cookie-cache use disabled. A verified session supplies
the student ID and name. The redirecting guard sends students without a verified
session to `/login`. Tutor actions and Progress readers also use typed denial
states. Dashboard layout and navigation provide presentation. Pages, actions, or
the data services they call enforce access.

### Protected page reads

| Route                                                                                                                                                      | Guard, selectors, and ownership                                                                                                                                                                                                                                                                                                                                                                                         | Projection and existing coverage                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Dashboard](<../src/app/(student)/dashboard/page.tsx>)                                                                                                     | `requireVerifiedStudent()` supplies the ID for `loadAssessmentOverview()`. [Career Context](../src/server/dashboard/career-context.ts) rederives the owner and validates the exact selected submitted attempt, active roadmap, and goal.                                                                                                                                                                                | Returns owned assessment summary and confidence separately, with role labels and a safe unavailable state. [Assessment](../src/server/assessment/assessment.test.ts) and [Career Context](../src/server/dashboard/career-context.test.ts) tests cover the projections.                                                                         |
| [Account](<../src/app/(student)/account/page.tsx>)                                                                                                         | `requireVerifiedStudent()` supplies the ID to `readOnboardingProgress()`.                                                                                                                                                                                                                                                                                                                                               | Displays session name and onboarding status. [Account tests](../src/features/account/student-account.test.ts) cover loading, unavailable, and onboarding states.                                                                                                                                                                               |
| [Onboarding](<../src/app/(student)/onboarding/page.tsx>)                                                                                                   | `requireVerifiedStudent()` supplies the owner for [onboarding reads](../src/server/onboarding/store.ts). The requested step is checked against saved progress.                                                                                                                                                                                                                                                          | Displays the owner's profile, interests, career goal, and confidence. [Store tests](../src/server/onboarding/store.test.ts) and [flow tests](../src/features/onboarding/onboarding-flow.test.ts) cover saved steps and recovery states.                                                                                                        |
| [Assessment home](<../src/app/(student)/assessment/page.tsx>)                                                                                              | Verified student ID scopes profile and attempt queries. Eligibility uses onboarding, the saved goal, and the diagnostic attempt limit.                                                                                                                                                                                                                                                                                  | Owned attempt history and the state-dependent next action. [Assessment flow tests](../src/features/assessment/assessment-flow.test.ts) cover resume, eligibility, and exhausted attempts.                                                                                                                                                      |
| [Assessment attempt](<../src/app/(student)/assessment/[attemptId]/page.tsx>) and [results](<../src/app/(student)/assessment/results/[attemptId]/page.tsx>) | Session-derived ID plus validated attempt UUID. [Assessment store](../src/server/assessment/store.ts) verifies the owned parent before loading child answers; evidence and prior attempts also use the owner. Missing and foreign attempts resolve to the same not-found behavior.                                                                                                                                      | Drafts expose the owner's saved inputs and public questions. Results expose that owner's submitted responses and awarded points. Answer keys and private rubrics stay server-side. [Store tests](../src/server/assessment/assessment.test.ts) cover both owners and modes.                                                                     |
| [Active Roadmap](<../src/app/(student)/dashboard/roadmap/page.tsx>) and [history version](<../src/app/(student)/dashboard/roadmap/[versionId]/page.tsx>)   | [Persistence readers](../src/server/roadmap/persistence.ts) obtain the verified session and scope parent and child records by owner. Version UUIDs are validated. Missing and foreign versions produce the same not-found result. Preview and review query parameters select server-built views.                                                                                                                        | Saved roadmap, task/completion state, and version metadata. Historical versions have no mutation controls. Active and version detail reads use read-only repeatable-read transactions. [Persistence tests](../src/server/roadmap/persistence.test.ts) cover ownership, archive behavior, and history.                                          |
| [Tutor](<../src/app/(student)/dashboard/tutor/page.tsx>)                                                                                                   | Page requires a verified student. [Context resolver](../src/server/tutor/context.ts) rechecks identity, saved goal, and the active owned roadmap. Task selections are checked against the current version and eligible skill.                                                                                                                                                                                           | Teaching fields and workspace choices only. [Context tests](../src/server/tutor/context.test.ts) cover signed-out, unverified, stale, missing, and foreign selections and the public teaching projection.                                                                                                                                      |
| [Progress](<../src/app/(student)/dashboard/progress/page.tsx>)                                                                                             | [Overview](../src/server/progress/read-model.ts), [next-step](../src/server/progress/next-step.ts), and [activity](../src/server/progress/activity.ts) readers independently derive identity. Owner filters scope assessment and roadmap records, with an owner-matched join for completion activity. The overview uses a read-only repeatable-read transaction. The route redirects an unauthorized overview to login. | Aggregate counts, evidence and confidence as distinct fields, allowlisted recommendations, and up to 25 activity items. No raw responses, owner identifiers, or ticket data. [Read-model tests](../src/server/progress/read-model.test.ts) and [next-step tests](../src/server/progress/next-step.test.ts) cover isolation and bounded output. |

### Actions and authentication endpoint

| Entry point                                                                                                                                                                                                | Auth, validation, and owner enforcement                                                                                                                                                                                                                                          | Read/write and response boundary                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Auth POST handler](../src/app/api/auth/[...all]/route.ts)                                                                                                                                                 | Public entry with [allowlisted operations](../src/server/auth/http.ts), exact origin and JSON content-type checks, a 4 KiB body limit, and per-operation schemas. Better Auth handles credential, verification/reset token, and session checks.                                  | Registration, verification, session, and recovery writes as applicable. Sanitized messages, intentional session cookies, and `Cache-Control: no-store`. [Auth HTTP tests](../src/server/auth/http.test.ts) cover origin, verification, reset, and revocation.                                                                                                                                                    |
| [Onboarding action](../src/features/onboarding/actions.ts)                                                                                                                                                 | Verified-session ID passed to the store. Validates fields, step order, and supported role/skill choices.                                                                                                                                                                         | Transactional changes to the owner's profile and selections. Safe form/field feedback or a return redirect.                                                                                                                                                                                                                                                                                                      |
| [Assessment actions](../src/features/assessment/actions.ts)                                                                                                                                                | Verified-session ID, attempt UUID, state and eligibility checks. Save locks the owned parent before replacing child responses.                                                                                                                                                   | Transactional draft or final scoring writes. Public question IDs in validation feedback, no score key or rubric. Store tests compare denied foreign and missing attempts and preserve the owner's draft.                                                                                                                                                                                                         |
| [Roadmap actions](../src/features/roadmap/actions.ts), [initial review form](../src/features/roadmap/initial-roadmap-preview.tsx), [adaptation form](../src/features/roadmap/roadmap-adaptation-panel.tsx) | Delegated persistence and review services derive the verified owner. Validate version, task, request ID, and review input as applicable. The signed reviews bind state and owner. Task lookup and composite foreign keys bind child records to the owner.                        | Transactional save, revision, or completion. Recheck current state and replay handling in the write path. Missing and foreign tasks return the same safe failure. [Initial confirmation review](../src/server/roadmap/initial-roadmap-review.ts) and [adaptation service](../src/server/roadmap/adaptation-service.ts) show the verification boundary.                                                           |
| [Tutor actions](../src/features/tutor/actions.ts)                                                                                                                                                          | Verified session before dispatch. Strict [request and response contracts](../src/server/tutor/contract.ts) validate operation, selectors, language, and size. [Practice](../src/server/tutor/practice.ts) binds signed tickets to the owner and context with a 15-minute expiry. | Offline explanation, practice issuance, and grading perform no application writes. The student receives a signed ticket and public options. Keys, rubric, and owner ID stay server-side. [Action tests](../src/features/tutor/actions.test.ts), [context tests](../src/server/tutor/context.test.ts), and [ticket tests](../src/server/tutor/practice.test.ts) cover denial, projections, tampering, and replay. |

## Throttling, caching, and follow-up evidence

- **P2-02 shared database rate limiting — PENDING EVIDENCE.** [Auth options](../src/server/auth/options.ts)
  configure `rateLimit: { enabled: true, storage: "database" }`. [Auth
  construction](../src/server/auth/index.ts) supplies the PostgreSQL-backed
  Drizzle adapter. Migration `0004_auth_rate_limit` creates the `rate_limit`
  table, and it is registered once in the local Drizzle journal. The HTTP
  wrapper maps throttles to a safe 429 response. [Rate-limit tests](../src/server/auth/rate-limit.test.ts)
  verify shared allowance across two Better Auth instances using one PGlite
  database, expired-bucket handling, and fail-closed behavior when the limiter
  table is unavailable. These tests do not prove that independent PostgreSQL
  processes or deployed Railway replicas share limiter state. The existing
  Tutor PostgreSQL CI workflow is not evidence of Better Auth cross-process
  rate-limit behavior. Railway Staging and Production migration application
  state remains unverified. Required evidence is to verify migration `0004`
  on the intended Staging database, confirm application/migration database
  identity, and establish shared limiter behavior across independent deployed
  instances. P2-01 trusted-IP uncertainty remains a separate dependency.
- **P2-04 private assessment artifact — BLOCKED.** `SAARTHI_FRONTEND_BANK_PATH`
  must be an absolute runtime path. [Artifact loading](../src/server/assessment/bank.ts)
  validates the JSON schema and fails closed for missing, unreadable, relative,
  malformed, or invalid files. Runtime computes SHA-256 over the parsed bank JSON
  and compares it with the stored assessment-version fingerprint; assessment
  operations require both a valid loaded bank and a matching fingerprint. The
  public question projection excludes accepted answers, rubric points, and
  explanations. Offline [bank tests](../src/server/assessment/bank.test.ts) and
  [assessment tests](../src/server/assessment/assessment.test.ts) cover loader
  validation, fingerprint ordering, public projection, unauthorized access, and
  missing or mismatched bank behavior.

  [Private deployment guidance](diagnostic-deployment.md) documents a read-only
  mount outside public asset directories and requires provisioning it on every
  runtime instance. No evidence proves Railway Staging or Production mount
  provisioning, replica availability, restart or redeploy persistence, deployed
  fingerprint parity, or deployed public/API exposure behavior. This source and
  offline evidence must not be treated as proof that the artifact is mounted or
  private in Railway. Closure requires verification on every runtime instance and
  fingerprint parity against the intended artifact.

- **P2-05 password-reset diagnosis — PARTIALLY VERIFIED.** Password-reset
  requests pass through Better Auth via the allowlisted
  `/api/auth/request-password-reset` operation. Each request receives a UUID
  correlation ID and request-scoped `AsyncLocalStorage` context. Diagnostics use
  allowlisted event names and safe categories/status/error-code fields. Better
  Auth 5xx responses and route exceptions return a generic correlated 503; mail
  configuration failure has a separate generic email-delivery 503. Passwords,
  tokens, reset URLs, email addresses, SMTP credentials, and message bodies are
  not recorded by the diagnostic events.

  Offline [route tests](../src/app/api/auth/[...all]/route.test.ts), [HTTP tests](../src/server/auth/http.test.ts),
  and [mail tests](../src/server/auth/mail.test.ts) cover correlation headers,
  generic 503 handling, Better Auth and database-adapter failures, SMTP
  rejection/configuration failures, expired/replayed reset links, and diagnostic
  sink failures. These use mocked Better Auth, memory adapters, and mocked
  Nodemailer; they are not SMTP or deployed-runtime evidence.

  The historical Railway incident establishes an application-upstream HTTP 503
  with approximately one-second duration, but no matching application
  correlation ID or diagnostic event is retained. The root cause therefore
  remains unknown; possible categories include auth initialization, database
  adapter failure, Better Auth 5xx, SMTP configuration/rejection/timeout, or
  another runtime issue. Closure requires sanitized deployed diagnostic evidence
  or explicit documented acceptance that the historical cause cannot be
  recovered. Deployed diagnostic verification must not be inferred from these
  offline tests.

- **P2-06 offline security regression — COMPLETE for previously recorded offline
  scope; current working-tree verification NOT ESTABLISHED.** The formal M8
  offline acceptance scope covers signed-out and unverified sessions, foreign
  IDs and owner isolation, malformed input, retries and rate limits, and
  sanitized failures. The reported M8 result of 274 tests across 21 files has
  no retained command output, report, date, commit SHA, or mapping to the
  current working tree, so that result is independently unverified.

  Historical evidence is preserved separately: M5 recorded 180 tests across 21
  files at commit `bd74ad6ccd991d3b7cee39dceb811a17af51252a`; M7 recorded 193
  tests across 21 files at commit `e93919ada0e96c63c86eb80a91195f40891b2001`.
  Those records also document historical TypeScript, ESLint, Prettier, and
  whitespace-check results. They do not establish the status of the current
  branch `feat/tutor-shared-admission-ci`, HEAD
  `bd56b94ff09c1d6ee542e862931a515fb0757080`, whose working tree is dirty.
  A new verification run for the current tree requires separate approval.

- **P2-01 trusted client IP — BLOCKED.** Better Auth is configured with
  `ipAddressHeaders: ["x-real-ip"]` in [Auth options](../src/server/auth/options.ts),
  and browser authentication uses same-origin `/api/auth/*` requests. The
  repository audit found no separate internal authentication HTTP caller,
  authentication worker, or `.railway.internal` reference. Supplied Railway
  Architecture screenshots show one visible production application service,
  `saarthi-ai`, and a staging application service, `exciting-encouragement`,
  with a visible database service. Both environments show public and private
  networking enabled. These observations do not establish that all
  authentication traffic exclusively uses public ingress, nor do they verify
  Railway's forwarding-header sanitization or spoofed-header resistance.
  External Railway integrations and the actual private-network request paths
  remain unverified. Do not invent trusted proxy CIDRs. Required release
  evidence is (1) verification of the actual authentication request path and
  (2) an approved controlled spoofed-header test in staging.
- **Phase 4 Tutor provider and fallback readiness — PARTIALLY VERIFIED.** The
  formal offline scope covers provider configuration, timeout and cancellation
  handling, output validation, privacy and fallback decisions using fake
  transports. [Tutor provider configuration](../src/server/tutor/provider.ts)
  fails closed unless `TUTOR_ENABLED` is explicitly enabled with valid
  settings; provider requests disable upstream fallback and deny data
  collection. [Tutor service](../src/server/tutor/service.ts) applies local
  duplicate suppression and shared PostgreSQL admission, quota and dispatch
  fencing, and records uncertain provider outcomes without retrying or using
  paid fallback. The offline provider, admission and service tests cover these
  behaviors for their recorded scope.

  The supplied retained [GitHub Actions run
  `48085770717`](https://github.com/rona346/saarthi-ai/actions/runs/48085770717)
  tested SHA `34d08de076c682326070a6c895bc3c6b57818cc3` and is reported to
  cover the PostgreSQL 16 cross-process admission, quota, dispatch-fencing and
  uncertain-dispatch scenarios in
  [the CI harness](../scripts/ci/independent-admission-process-test.ts).
  This run record is not present in the current source-controlled evidence;
  its identity is retained here on the supplied record and is therefore not
  independently reverified in this repository.

  The current local candidate is branch
  `feat/tutor-shared-admission-ci`, HEAD
  `bd56b94ff09c1d6ee542e862931a515fb0757080`. The tested SHA is absent from
  the local Git object database, so ancestry to the current candidate has not
  been established. The CI result must not be treated as verification of the
  current dirty working tree or a release candidate. `TUTOR_ENABLED=false`
  remains required for release; the CI worker's enabled setting is confined to
  its synthetic fake-transport harness. Live provider and Railway/deployed
  Tutor behavior remain unverified and are outside this approved offline
  milestone scope.

- **Personalized caching — deployment verification open.** [Next configuration](../next.config.ts)
  enables Cache Components and partial prefetching. A source search under
  `src` found no application `use cache` or `unstable_cache` use. Navigation
  renders independently of private data reads. Auth responses are `no-store`.
  Verify personalized HTML and RSC responses, CDN behavior, and session switching
  in the intended deployment. Two-owner server tests do not exercise those layers.
- **Live Tutor — activation gate.** [Service wiring](../src/server/tutor/service.ts)
  has no runtime transport. The injected transport seam uses process-local
  duplicate suppression and [bounded provider requests](../src/server/tutor/provider.ts).
  Shared admission, cross-instance deduplication, provider logging and retention,
  and spending controls require separate evidence before live activation.
- **Roadmap query growth — medium.** [Persistence](../src/server/roadmap/persistence.ts)
  loads all active revisions before choosing the latest and also offers an
  unbounded owner-history query. Validate query and payload cost with long-history
  fixtures. The observed queries apply owner filters.
- **Roadmap signing key lifecycle — low.** Initial and adaptation review
  signatures use distinct purpose strings with the auth secret. Document and test
  how rotation affects pending confirmations.

## Phase 3 browser evidence

The retained execution results below are sourced from
[M8 Phase 3 evidence](milestone-8-phase3-evidence.md). They are local guarded
Ubuntu QA evidence only and do not establish Railway, CDN, cross-replica, or
production behavior.

- **P3-A protected-route browser matrix — PARTIALLY VERIFIED / PENDING
  EVIDENCE.** The retained result is 2/2 passed across the ten protected-route
  scenarios. The current `protected-routes.spec.ts` contains a third
  populated-fixture test, but no matching retained execution result exists for
  that test. The guarded Ubuntu environment is currently not configured, so no
  new execution is claimed.
- **P3-B responsive browser QA — COMPLETE for the recorded local responsive
  scope.** The retained result is 30/30 passed across the ten routes at
  1440x900, 768x1024, and 375x812. This status is limited to the recorded local
  responsive run.
- **P3-C accessibility — PARTIALLY VERIFIED.** The retained result is 11
  passed, 1 intentionally skipped, and 0 failed. Automated keyboard, focus,
  disclosure/status, and rendered contrast checks were recorded. Manual
  screen-reader verification remains pending.
- **P3-D cache/RSC/account isolation — PARTIALLY VERIFIED.** The retained
  result is 1/1 local guarded test passed, recording `no-store` behavior, an
  observed RSC response, foreign assessment denial, account switching, reload,
  and browser Back checks. Deployed CDN, cross-replica, and production cache
  evidence remains unverified.

## Phase 5 production-readiness closeout

No separate Phase 5 closeout document is present in the repository. This
section consolidates the retained Phase 2, Phase 3, and Phase 4 evidence above
without treating missing deployment evidence as a pass.

| Gate                                | Status                         | Verified evidence                                                                                                                                                                                                                                  | Pending evidence, blocker, or required decision                                                                                                                                                                                                     |
| ----------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P5-01 Release identity**          | **PENDING EVIDENCE**           | Current local candidate is branch `feat/tutor-shared-admission-ci` at HEAD `bd56b94ff09c1d6ee542e862931a515fb0757080`. The retained Phase 4 Actions record identifies run `48085770717` and tested SHA `34d08de076c682326070a6c895bc3c6b57818cc3`. | The tested SHA is absent from the local Git object database; ancestry to the current release candidate is not established. Exact approved release and deployed commit identity still require evidence.                                              |
| **P5-02 Deployment health**         | **BLOCKED**                    | Local P3 browser suites establish only isolated synthetic QA behavior.                                                                                                                                                                             | No retained evidence establishes deployed Railway route health, artifact provisioning, migration state, or deployed-build parity. Sanitized deployment and application evidence is required.                                                        |
| **P5-03 Security consolidation**    | **BLOCKED / PENDING EVIDENCE** | P2-06 is complete for its previously recorded offline scope; P2-01 is blocked; P2-02 is pending evidence; P2-03 is partially verified; P2-04 is blocked; P2-05 is partially verified. P3-A, P3-C, and P3-D remain partial as recorded above.       | Required Railway trusted-IP, shared rate-limit, private-artifact, password-reset diagnostic, populated browser-fixture, and manual screen-reader evidence remain unresolved. Explicit release acceptance is required for any limitation not closed. |
| **P5-04 Integration consolidation** | **PARTIALLY VERIFIED**         | P3-B is complete for the recorded 30/30 local responsive run. Phase 4 provider/fallback and PostgreSQL admission evidence is complete for the recorded offline/CI scope.                                                                           | P3-A populated-route evidence is missing; P3-C screen-reader verification is pending; P3-D deployed/CDN/cross-replica evidence is unverified. The Phase 4 tested SHA is not linked to the current candidate.                                        |
| **P5-05 Operational readiness**     | **BLOCKED**                    | Failure handling, feature gates, and offline fallback controls are documented in source and tests. `TUTOR_ENABLED=false` remains mandatory.                                                                                                        | Monitoring, rollback, deployed failure handling, Railway environment isolation, artifact persistence, migration application, and production password-reset evidence are not established. These require separate approved operational verification.  |
| **P5-06 Final recommendation**      | **NOT READY**                  | The repository contains meaningful offline, CI, and isolated browser evidence.                                                                                                                                                                     | Mandatory release gates remain unverified or blocked; therefore `ACCEPT` is not supported by the recorded evidence.                                                                                                                                 |

### Final Phase 5 recommendation

**NOT READY.** The minimum evidence needed before reconsideration is:

1. Establish the approved release candidate identity and compare it with the
   tested Phase 4 SHA and the deployed Railway commit.
2. Verify Railway trusted client-IP handling with the actual request path and
   an approved controlled staging spoofed-header test.
3. Verify migration `0004`, shared limiter state, and private assessment-artifact
   provisioning/fingerprint parity in the intended deployment.
4. Retain sanitized deployed password-reset diagnostics or explicitly accept
   that the historical incident cannot be recovered.
5. Complete the missing P3-A populated fixtures, P3-C manual screen-reader
   review, and P3-D deployed/CDN evidence as required by the release review.

Live Tutor activation remains outside this closeout: the release condition is
`TUTOR_ENABLED=false`, and offline fake-transport/CI evidence does not verify
live provider behavior.

## Phase 1 offline assertions

The added cases reuse in-memory PGlite, a synthetic diagnostic bank, and local
session fixtures. Distinct Student A and B answers demonstrate child-record
isolation and denied foreign finalization. The Roadmap and Progress checks run
through the actual session guard with a fake Better Auth session source. They
assert denial before database access, equivalent missing and foreign version
results, and safe projections as the active fixture changes from A to B and
back to A. The disposable Roadmap schema also rejects a cross-owner completion
at its composite foreign key. Stored profile, assessment, roadmap, and completion rows are compared
before and after Roadmap and Progress reads and Tutor actions.
