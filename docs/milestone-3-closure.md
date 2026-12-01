# Milestone 3 closure

**Status: COMPLETE.** Closure approved on 1 December 2026 with the verification limitations recorded below.

All live M3 QA used a separate, isolated Neon project and test database. The
final read-only snapshot showed 15 application tables, three migration journal
entries matching the local migration hashes, two verified synthetic accounts,
three submitted attempts belonging to Student A, and no recovery records.
Automated tests used disposable fixtures.

## Evidence by phase

| Phase                                     | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Authentication Foundation              | Both synthetic students signed in through Edge. Student B signed out, subsequent private routes redirected to sign-in, and the isolated database showed zero active sessions for B. Student A reached the protected Account and Dashboard pages with a fresh session after password recovery.                                                                                                                                                     |
| 2. Email Verification & Password Recovery | Both synthetic accounts were confirmed email-verified. The verification and recovery flows used the configured Brevo SMTP transport. Student A’s reset changed the credential record, consumed the recovery record, and cleared the pre-reset sessions. The new password authenticated successfully. Previous-password and replay coverage is recorded below.                                                                                     |
| 3. Student Onboarding                     | Student A’s completed onboarding, saved academic details, and Frontend Developer target were visible in the authenticated browser. Persistence, editing, and resume passed in automated tests.                                                                                                                                                                                                                                                    |
| 4. Diagnostic Assessment                  | Student A saved and submitted `frontend-v1` assessments through Edge. The live interface prevented starting a fourth attempt after three submissions. Neon contained exactly three submissions, and automated tests verified the server-side limit.                                                                                                                                                                                               |
| 5. Assessment Results & Skill Evidence    | The three submissions scored **7/10**, **10/10**, and **9/10** in order. Browser results matched stored scores and history. Previous-result navigation worked, and verified evidence was displayed separately from self-reported skills.                                                                                                                                                                                                          |
| 6. Protected Dashboard & Demo Separation  | A saved draft reopened through its direct URL and the dashboard resume link. Student B saw B’s own dashboard and empty history. A’s two result URLs and then-open third draft returned not found for B, without revealing scores, answers, or evidence. Read-only comparisons confirmed A’s records were unchanged by the isolation checks. Signed-out visitors were redirected from private routes, and `/demo` displayed labelled example data. |
| 7. Final QA, Security Checks & M3 Closure | Final quality checks passed. Live checks covered protected routes, account isolation, recovery record consumption, and session revocation. The accepted limitations below define the scope of closure.                                                                                                                                                                                                                                            |

## Accepted verification limitations

- **Previous-password rejection:** Automated verification passed. A live sign-in attempt using the previous password was not performed.
- **Recovery-link replay:** Automated tests rejected both consumed and expired tokens. Live replay submission was intentionally skipped. A reset form appearing when the used link was reopened did not establish token validity. Read-only verification found no remaining recovery record.
- **Onboarding editing and resume:** Automated tests passed. Live browser verification of editing and resume was not completed.

## Final QA

| Check                       | Result                                      |
| --------------------------- | ------------------------------------------- |
| Vitest                      | **52 tests passed across 8 suites**         |
| TypeScript                  | PASS                                        |
| ESLint                      | PASS with zero warnings                     |
| Prettier                    | PASS                                        |
| Drizzle consistency         | PASS                                        |
| Production build            | PASS                                        |
| Production dependency audit | PASS with no known vulnerabilities reported |
