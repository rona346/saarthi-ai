# M8 — Integration, Security & Quality

**Status: Kickoff documented. Implementation awaits approval.**

M7 is formally closed for the verified offline engineering scope. Its open
browser and accessibility checks remain tracked below. M8 follows the existing
milestone order.

## Scope

1. Application-wide integration reliability across the existing student flows.
2. Authentication and authorization hardening with the existing Better Auth
   session model.
3. Owner-scoped data access and privacy across reads, mutations, and response
   projections.
4. Route Handler and Server Action validation, safe error handling, and
   rate-limit readiness, including the limits of process-local controls.
5. Offline Tutor provider configuration and fallback verification.
6. Security, integration, and regression testing with synthetic fixtures.
7. Production-readiness risks, release gates, and evidence-based remediation.

Work stays in the existing Next.js App Router application, using Better Auth,
Drizzle ORM, Neon PostgreSQL, and the current server modules and routes.

## Proposed execution phases

| Phase                                     | Work                                                                                                                                                                                                          | Acceptance evidence                                                                                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Integration and security baseline      | Inventory protected routes, Server Actions, Route Handlers, owner-scoped queries, error boundaries, and existing tests. Record reproducible gaps and rank them by impact.                                     | A route-to-guard and operation-to-owner matrix, with confirmed findings, test coverage, and open questions.                                     |
| 2. Authorization, validation, and privacy | Address approved gaps in session enforcement, ownership, input validation, and error handling. Review rate limits and identify operations that require shared enforcement.                                    | Offline tests for signed-out and unverified sessions, foreign IDs, malformed input, retries, and sanitized failures.                            |
| 3. Integration and isolated browser QA    | Regress the student flows with disposable fixtures. Restore the guarded synthetic QA session and complete the M7 browser checks below when it is available.                                                   | Route and viewport results, keyboard and screen-reader findings, and reproducible defects with their remediation status.                        |
| 4. Tutor provider and fallback readiness  | Review OpenRouter configuration, timeout and cancellation handling, output validation, privacy settings, and fallback decisions using fake transports. Document quota and duplicate-suppression requirements. | Tests demonstrate fail-closed configuration and that uncertain failures do not trigger retries or paid fallback. Live traffic remains disabled. |
| 5. Production-readiness review            | Consolidate verified results and prioritize unresolved risks. Record release gates and any remediation that needs separate approval.                                                                          | A release recommendation tied to confirmed security, integration, and browser evidence.                                                         |

## Recommended first task

Approve **Phase 1 — Integration and security baseline** first. Trace the
verified session and ownership checks at every student route, Server Action,
and Route Handler. Inventory the affected records and inputs, map existing
offline tests to those boundaries, and document any reproducible gaps with
severity and the smallest proposed correction. Deliver the baseline for review
before changing behavior.

## Carried-forward M7 verification

| Open check               | Required evidence                                                                                                                                                                                                                                                                                        |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Authenticated browser QA | Use the approved isolated environment and existing synthetic student. Cover `/dashboard`, `/account`, `/onboarding`, `/assessment`, `/assessment/[attemptId]`, `/assessment/results/[attemptId]`, `/dashboard/roadmap`, `/dashboard/roadmap/[versionId]`, `/dashboard/tutor`, and `/dashboard/progress`. |
| Responsive layout        | Record desktop, tablet, and narrow mobile viewports and check reflow, overflow, navigation, controls, and long content.                                                                                                                                                                                  |
| Accessibility            | Verify keyboard and skip-link operation, visible focus, drawer and dialog focus restoration, disclosures, and status announcements. Record screen-reader results separately from markup checks.                                                                                                          |
| Input-border contrast    | Measure the rendered onboarding, assessment, and Tutor controls in the browser. Record the affected states and any proposed remediation for approval.                                                                                                                                                    |

Resume browser work only with the approved guarded startup, an authorized
synthetic session, and safe fixtures. See the [M7 closure](milestone-7-closure.md)
for the offline evidence and token measurements.

## Tutor provider boundaries

Keep `TUTOR_ENABLED=false` unless separately approved. Use static inspection
and offline tests with fake transports to assess configuration and fallback.
Keep existing Offline Explanation Mode and deterministic practice available
within their current scope. Live calls, credit purchases, billable usage, and
access to `.env` secrets are outside this kickoff. Shared quotas, cross-instance
deduplication, and provider privacy approval remain gates before enabling live
traffic.
