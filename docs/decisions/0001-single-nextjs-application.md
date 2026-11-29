# ADR 0001: Begin with one Next.js application

**Status:** Accepted

Saarthi starts as one Next.js application rather than a monorepo. The first
release has one user experience and one deployment target, so a monorepo would
create maintenance overhead without a current product need.

Feature folders, shared UI primitives, and server-only boundaries are retained
so database, AI, and domain code can move into packages later if scale requires it.
