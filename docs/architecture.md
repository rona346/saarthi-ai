# Saarthi AI 2.0 architecture

## Current scope

Milestone 1 creates a single Next.js application and its engineering foundation.
Authentication, database access, AI calls, and student workflows are intentionally
not implemented yet.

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
```

## Planned server boundaries

Future Route Handlers and server-only services will validate input with Zod,
authorize the authenticated user, call deterministic domain logic, and then read
or write PostgreSQL through Drizzle. OpenAI calls will be made only from
server-side modules and their structured results will be validated before use.

## AI design boundary

The five responsibilities—assessment, career strategy, tutor, project mentor,
and progress intelligence—will remain modular behind one controlled orchestrator.
No autonomous agent framework is part of the initial architecture.
