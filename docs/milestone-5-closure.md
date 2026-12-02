# Milestone 5 closure

**Status: Formally closed for the approved saved-roadmap engineering scope.**
The verification and rollout limitations below remain open.

## Approved scope and integration evidence

| Task                                            | Verified behavior                                                                                                                                                                                                                                                                                                                                                |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Roadmap Contract & Deterministic Preview** | The server generates a deterministic preview from the verified student's saved goal and Career Role Catalog v1. The contract validates task identity, order, and evidence provenance. Preview tasks start as planned, with completion tracked separately.                                                                                                        |
| **2. Learning Milestones & Goals**              | Owner-scoped persistence retains active and historical roadmap versions. Completion retries preserve the original timestamp. Carry-forward uses a saved completion from the immediately preceding version of the same roadmap and requires matching task keys, normalized objectives, and ordered completion criteria. Historical dashboard views are read-only. |
| **3. Skill Development Sequence**               | Versioned rules generate ordered stages and parallel skill groups for all five catalog roles. Active and historical views use the selected saved version and its completion records. Effort ranges are curated estimates for practice activities.                                                                                                                |
| **4. Adaptive Roadmap Updates**                 | Review and dismissal are read-only. Explicit confirmation rebuilds and validates the proposal on the server. Tests cover stale evidence and progress, exact retries, goal-change archival, and rollback.                                                                                                                                                         |

## Final verification

| Check                                          | Result                                                            |
| ---------------------------------------------- | ----------------------------------------------------------------- |
| `pnpm test --maxWorkers=1`                     | **PASS. 180 tests across 21 files, with zero failures or skips.** |
| `pnpm exec tsc --noEmit --incremental false`   | PASS                                                              |
| `pnpm exec eslint . --max-warnings 0`          | PASS, zero warnings                                               |
| `pnpm exec prettier --check .`                 | PASS                                                              |
| `pnpm build`                                   | PASS                                                              |
| Offline Drizzle consistency and SQL comparison | PASS                                                              |
| Git whitespace checks                          | PASS                                                              |

The final integration suite included disposable PGlite fixtures. The offline
schema comparison verified the migration journal and snapshot chain, and matched
the current schema to snapshot `0003`. Migration `0003_roadmap_persistence` adds
five tables. Its SQL matched 39 columns, 11 unique or composite keys, 14 checks,
8 foreign keys, and 4 indexes.

## Historical closure finding and follow-up

At the original M5 closure audit, the first-roadmap save service was tested.
Students without an active roadmap reached the dashboard empty state and had no
student-facing way to save their first plan.

The separate First Roadmap Creation Flow has since been implemented and locally
verified. Verified students without an active roadmap can preview their first
plan, explicitly confirm it, and save the reviewed preview.

## Remaining limitations

- **Independent PostgreSQL connection contention is unverified.** Local tests
  exercised stale diagnostic and completion changes and request retries. Lock
  contention across separate PostgreSQL connections remains outside that evidence.
- **Live browser, responsive layout, and screen-reader QA are pending.** The
  automated UI checks cover rendered markup and route behavior.
- **Migration `0003_roadmap_persistence` has not been applied to external Neon.**
  Migration execution during verification was limited to disposable PGlite
  fixtures.
