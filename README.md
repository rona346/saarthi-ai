# Saarthi AI 2.0

**From Confusion to Career Confidence.**

Saarthi AI is an AI-first Career Operating System being built to help students
understand their capabilities, develop practical skills, and make informed career
progress. The product will be delivered incrementally, beginning with the Career
Sprint workflow.

## Milestone 1 status

The project foundation is complete: a strict TypeScript Next.js application,
Tailwind CSS v4, shadcn/ui configuration, semantic design tokens, formatting,
unit testing, and initial architecture documentation.

The following are deliberately not implemented in this milestone: authentication,
PostgreSQL/Drizzle, Better Auth, OpenAI integration, AI agents, and student-facing
workflows.

## Local development

1. Copy `.env.example` to `.env.local` and populate values only when their
   corresponding milestone starts.
2. Run `pnpm dev` and visit `http://localhost:3000`.

## Quality commands

```bash
pnpm lint
pnpm format:check
pnpm test
pnpm build
```

## Documentation

- [Architecture](docs/architecture.md)
- [Design system](docs/design-system.md)
- [Architecture decisions](docs/decisions/0001-single-nextjs-application.md)
