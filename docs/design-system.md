# Saarthi design system foundation

## Visual intent

Saarthi uses calm, high-clarity enterprise surfaces: emerald signals progress and
guidance, while deep navy provides structure. White and slate surfaces preserve
readability for long learning sessions.

## Core tokens

| Token           | Value     | Use                                   |
| --------------- | --------- | ------------------------------------- |
| Primary emerald | `#047857` | Primary actions and positive progress |
| Accent emerald  | `#10b981` | Focus rings and supportive emphasis   |
| Deep navy       | `#0f172a` | Navigation and strong hierarchy       |
| Background      | `#f8fafc` | Application canvas                    |
| Border          | `#e2e8f0` | Quiet visual separation               |
| Card radius     | `12px`    | Cards and panels                      |

The source of truth for application CSS variables is `src/app/globals.css`.
Typed values for future TypeScript consumers live in `src/lib/design-tokens.ts`.

## Interaction and accessibility

- Use semantic shadcn/Radix primitives before custom interactive elements.
- Preserve keyboard focus with the emerald focus ring.
- Keep motion between 150ms and 250ms and honour reduced-motion preferences when
  motion is introduced.
- Meet WCAG AA contrast for text and interactive controls.
- Use responsive layouts from mobile upward; do not hide essential actions on
  smaller screens.
