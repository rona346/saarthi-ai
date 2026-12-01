# Saarthi AI 2.0 architecture

## Current scope

Saarthi uses a single Next.js application. Milestone 3 adds student identity,
onboarding, the Frontend Developer diagnostic, private results, and the protected
dashboard to the public site and demo. Milestone 4 adds the server-side Career
Intelligence Engine and is formally closed.

## Application shape

The application uses the Next.js App Router, React, strict TypeScript, Tailwind
CSS v4, shadcn/ui, and feature-oriented folders. This preserves a simple first
release while keeping clear seams for future modules.

```text
src/
  app/          Route shells and server entry points
  components/   Reusable UI primitives and shared presentation
  features/     Product modules, introduced one milestone at a time
  lib/          Framework-neutral utilities and design tokens
  server/       Auth, database schemas, and owner-scoped student services
```

## Student data and authentication

The auth Route Handler validates requests before calling Better Auth. Student
pages and server actions require a verified session. Onboarding and assessment
services use the session's student ID to scope queries. A single ordered Drizzle
journal covers identity, onboarding, and diagnostic tables.

The diagnostic is versioned. The server grades structured answers and stores
verified evidence separately from profile ratings. Retakes reuse the same
questions, so score comparisons describe practice across attempts. The public
`/demo` uses labelled example data. The private `/dashboard` uses the signed-in
student's records.

## M4 career intelligence engine

The server-only recommendation entry point under
`src/server/career-intelligence` accepts an optional role slug. Student Profile
Intelligence resolves identity from the verified session and opens one read-only,
repeatable-read snapshot for owner-scoped onboarding and submitted diagnostic
evidence. Career Suitability Analysis reuses that snapshot across every requested
role.

Role Catalog v1 supplies all five seeded role slugs, curated core and supporting
skill priorities, rationale, and source references. Skill Gap Analysis compares
the snapshot against those definitions. Suitability combines evidence coverage
with stated goals and interests. Explainable Career Recommendations preserve
the evaluation and add practice or evidence-gathering suggestions, in catalog
order.

The latest submitted diagnostic supplies its version, source role, submission
date, and per-skill points and question counts. Self-reported confidence stays
separate from verified evidence. A single-question result is limited evidence.
Evidence from a different role provides context about shared skills. Missing
evidence leaves ability unknown.

See the [M4 closure report](milestone-4-closure.md) for integration evidence and
release limitations.

## AI design boundary

The five responsibilities—assessment, career strategy, tutor, project mentor,
and progress intelligence—will remain modular behind one controlled orchestrator.
No autonomous agent framework is part of the initial architecture.
