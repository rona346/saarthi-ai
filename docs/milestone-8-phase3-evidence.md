# M8 Phase 3 Browser QA Evidence

## Evidence scope

The M8 kickoff defines the carried-forward browser checks as follows:

- Authenticated browser QA covers `/dashboard`, `/account`, `/onboarding`,
  `/assessment`, `/assessment/[attemptId]`, `/assessment/results/[attemptId]`,
  `/dashboard/roadmap`, `/dashboard/roadmap/[versionId]`, `/dashboard/tutor`,
  and `/dashboard/progress`.
- Responsive evidence records desktop, tablet, and narrow-mobile viewports and
  checks reflow, overflow, navigation, controls, and long content.
- Accessibility evidence covers keyboard and skip-link operation, visible focus,
  drawer/dialog focus restoration, disclosures, and status announcements, with
  screen-reader results recorded separately.
- Rendered input-border contrast is measured for onboarding, assessment, and
  Tutor controls.

Source: `docs/milestone-8-kickoff.md:46-55`.

## P3-A protected-route matrix

Execution environment: isolated Ubuntu QA workspace with guarded local
PostgreSQL, synthetic Student A/Student B fixtures, and the real Better Auth
sign-in flow. No production or deployed environment was used.

Test command:

```text
pnpm exec playwright test tests/e2e/protected-routes.spec.ts --config=playwright.account-isolation.config.ts
```

Result: **2/2 passed**.

- Signed-out visitors were redirected across all ten protected routes.
- Authenticated Student A reached all ten route scenarios.
- Existing owner-scoped and private-content assertions remained in force.

## P3-B responsive matrix

Test command:

```text
pnpm exec playwright test tests/e2e/responsive-routes.spec.ts --config=playwright.account-isolation.config.ts
```

Result: **30/30 passed** in 58.1 seconds.

| Viewport      | Dimensions |      Results |
| ------------- | ---------: | -----------: |
| Desktop       | 1440 x 900 | 10/10 passed |
| Tablet        | 768 x 1024 | 10/10 passed |
| Narrow mobile |  375 x 812 | 10/10 passed |

The suite checks route reachability, route-specific redirects/not-found state,
main headings, Student B content exclusion, viewport overflow for visible
controls, and desktop versus mobile dashboard navigation behavior.

## P3-C accessibility and contrast

Execution environment: isolated Ubuntu QA workspace with the guarded local
Playwright setup and synthetic fixtures. No production or deployed environment
was used.

Test file: `tests/e2e/accessibility.spec.ts`.

Result: **11 passed, 1 skipped, 0 failed**.

- Keyboard skip-link and visible-focus checks passed at the tested viewports.
- Tablet and narrow-mobile dashboard drawer checks passed, including dialog
  focus entry, Escape closing, and focus restoration.
- The desktop drawer case was intentionally skipped because the drawer is not
  rendered at the desktop breakpoint.
- Disclosure, status/alert, and rendered control-boundary checks completed for
  the available synthetic fixture states.
- The light-theme authored control-border styling correction was included in
  the reviewed source before this result.

Automated accessibility, keyboard, focus, disclosure, status/alert, and
rendered contrast checks were executed in this result. Manual screen-reader
verification remains pending; automated DOM and browser checks do not establish
screen-reader acceptance.

## P3-D cache, RSC and account-isolation evidence

Execution environment: isolated Ubuntu QA workspace using the Windows source
sync and the guarded local Playwright configuration. No production, Railway,
CDN, or deployed environment was used.

Test file: `tests/e2e/cache-isolation.spec.ts`.

Test name: `keeps personalized documents and RSC responses isolated after account switching`.

Result: **1 passed, 0 failed**. The reported test duration was 19.5 seconds.

The passing scenario executed:

- Student A authenticated assessment navigation and private-marker baseline.
- Logout and Student B sign-in in the same browser context.
- Student B protected-route navigation.
- Foreign assessment access expecting a 404.
- Reload checks.
- Browser Back navigation.
- Absence of Student A's private marker in Student B rendered content and
  captured classified response bodies.
- Explicit document-response presence assertions for Student A's assessment
  navigation and Student B's dashboard navigation.

The retained sanitized response metadata records pathname, classification,
status, `Cache-Control`, `Vary`, `ETag`, `Age`, and `Content-Type`. Every
recorded response had `Cache-Control: no-store`. The observed `Vary` value was
`rsc, next-router-state-tree, next-router-prefetch,
next-router-segment-prefetch, Accept-Encoding`. ETag and Age values were not
present in the supplied metadata and are therefore not treated as verified.

Document responses were observed for login, dashboard, progress, Tutor, and
assessment routes. An actual RSC response was observed for `/account` with
status 200, content type `text/x-component`, classification `rsc`, and
`Cache-Control: no-store`. This does not establish that every dashboard route
produced an RSC response. No claim is made about prefetch responses beyond the
test's existing observation/limitation annotations.

The existing assertions passed for account switching, protected routes,
foreign assessment denial, reload, browser Back, and Student-A private-marker
exclusion.

The local browser execution completed, but it does not establish Railway or CDN
cache behavior, cross-replica intermediary behavior, or deployed-build behavior.
The test has only a Student-A private marker; dedicated Student-B private
markers and dedicated Tutor/Progress markers remain unavailable. Additional
runtime cache-header, RSC/prefetch, and deployed/CDN evidence remains pending
or unverified.

## Coverage limitations and pending evidence

- The roadmap-version case uses an unknown UUID and verifies the rendered
  not-found state; it does not exercise a populated `RoadmapView`.
- The local seed creates a draft assessment attempt, so the results route checks
  its redirect to the draft attempt rather than a submitted-results browser
  fixture.
- Tutor and Progress private-data isolation has not been proven with dedicated
  markers for either student.
- Manual screen-reader verification for P3-C remains pending.
- P3-D deployed/Railway/CDN behavior and cross-replica intermediary behavior
  remain unverified. Prefetch production was not established by the supplied
  evidence, and ETag/Age were absent from the observed metadata.

These browser results are isolated QA evidence only. They do not establish
Railway, Neon, production, or deployed-build behavior.

## Next.js warning

During the passing responsive suite, Next.js reported a
`blocking-prerender-dynamic` warning through:

`getVerifiedStudent()` → `requireVerifiedStudent()` → `DashboardLayout`.

The warning did not fail any of the 30 responsive browser tests. Its impact on
prerendering, streaming, caching, and performance requires separate
investigation. It is not classified here as a security vulnerability, and no
correction has been approved or implemented for it.

## P3-C accessibility audit checklist

### Automated browser checks

- Tab through every protected route's primary navigation and controls.
- Verify the dashboard skip link becomes visible and focuses the intended main
  content target.
- Verify all interactive controls have accessible names and visible focus styles.
- Open and close the mobile dashboard drawer at tablet and mobile widths.
- Verify drawer focus enters the dialog, close control is reachable, and focus
  returns to the trigger after closing.
- Exercise disclosures, collapsible explanations, and other expandable controls.
- Verify loading, unavailable, validation, and error messages use appropriate
  status/alert semantics.
- Check keyboard operation of onboarding, assessment, Tutor, roadmap, and
  progress controls.
- Measure rendered input-border contrast for onboarding, assessment, and Tutor
  controls in relevant normal, focused, disabled, and error states.

### Manual screen-reader checks

- Record heading hierarchy and landmark navigation for all ten routes.
- Confirm route changes, drawer state changes, validation errors, loading states,
  and status announcements are announced meaningfully.
- Confirm icon-only controls expose useful names and decorative icons are hidden.
- Confirm no private Student A content is announced after account switching.

Screen-reader results must be recorded separately from markup or automated
browser assertions.

## Consolidated Phase 3 status

| Workstream                       | Status      | Evidence position                                                                                                                                  |
| -------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-A protected-route matrix      | **PARTIAL** | 2/2 passed; documented populated-route and private-marker fixture gaps remain.                                                                     |
| P3-B responsive browser QA       | **PASS**    | 30/30 passed across desktop, tablet, and narrow-mobile viewports; the prerender warning remains documented.                                        |
| P3-C accessibility and contrast  | **PARTIAL** | 11 passed, 1 intentionally skipped, 0 failed; manual screen-reader verification remains pending.                                                   |
| P3-D cache/RSC/account isolation | **PARTIAL** | 1/1 passed with document and private-marker checks; runtime header values, RSC/prefetch production, and CDN behavior are not retained or verified. |

Overall M8 Phase 3 status: **PENDING**. The available isolated browser evidence
does not establish production cache isolation, deployed identity, CDN behavior,
or complete accessibility acceptance.
