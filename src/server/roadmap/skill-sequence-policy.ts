import "server-only";

import { z } from "zod";
import { careerRoleCatalogV1 } from "@/server/career-intelligence/role-catalog";

type CatalogRole = (typeof careerRoleCatalogV1.roles)[number];
type RoleSlug = CatalogRole["roleSlug"];
type SkillSlug = CatalogRole["skills"][number]["skillSlug"];
type RoleSkill<Role extends RoleSlug> = Extract<
  CatalogRole,
  { roleSlug: Role }
>["skills"][number]["skillSlug"];

const text = z.string().trim().min(1);
const edge = z.strictObject({
  fromSkillSlug: z.enum(
    careerRoleCatalogV1.roles.flatMap(({ skills }) =>
      skills.map(({ skillSlug }) => skillSlug),
    ),
  ),
  toSkillSlug: z.enum(
    careerRoleCatalogV1.roles.flatMap(({ skills }) =>
      skills.map(({ skillSlug }) => skillSlug),
    ),
  ),
  rationale: text,
});

export const skillDependencySchema = z.discriminatedUnion("kind", [
  edge.extend({ kind: z.literal("recommended-before") }),
  edge.extend({ kind: z.literal("activity-prerequisite"), activityReference: text }),
]);

export const practiceEffortSchema = z
  .strictObject({
    kind: z.literal("estimated-practice-time"),
    minMinutes: z.int().positive(),
    maxMinutes: z.int().positive(),
    basis: text,
    uncertainty: text,
  })
  .refine(({ minMinutes, maxMinutes }) => minMinutes <= maxMinutes, {
    path: ["maxMinutes"],
    message: "The upper estimate must be at least the lower estimate.",
  });

type Dependency = z.infer<typeof skillDependencySchema>;
type Effort = z.infer<typeof practiceEffortSchema>;
type RoleDependencies = {
  readonly [Role in RoleSlug]: readonly (Dependency & {
    fromSkillSlug: RoleSkill<Role>;
    toSkillSlug: RoleSkill<Role>;
  })[];
};

function estimate(
  minMinutes: number,
  maxMinutes: number,
  basis: string,
  uncertainty: string,
) {
  return Object.freeze(
    practiceEffortSchema.parse({
      kind: "estimated-practice-time",
      minMinutes,
      maxMinutes,
      basis,
      uncertainty,
    }),
  );
}

// Published guidance is pinned to Roadmap Planning v1 and Role Catalog v1.
// Duration bands assume one pass with a working setup and a small example.
const effortBySkill = Object.freeze({
  html: estimate(
    25,
    45,
    "Build a small form and check its heading, associated labels, and submit control.",
    "Setup and revisions to the markup can add time.",
  ),
  css: estimate(
    30,
    60,
    "Style a sample card and check readability at two viewport widths.",
    "Layout debugging and browser familiarity can change the time needed.",
  ),
  javascript: estimate(
    25,
    45,
    "Write a small filtering function and compare expected and actual output for empty and populated inputs.",
    "Debugging and familiarity with the chosen runtime can change the time needed.",
  ),
  accessibility: estimate(
    20,
    40,
    "Run a keyboard-only check on one form and record tab order, visible focus, and control names.",
    "This assumes an existing form and covers one check. Fixes or assistive technology testing take additional time.",
  ),
  git: estimate(
    15,
    30,
    "Make two small commits in a practice repository and explain one change in the diff.",
    "This assumes Git and a practice repository are already set up.",
  ),
  sql: estimate(
    35,
    65,
    "Join two sample tables, group results, and verify one grouped count against source rows.",
    "This assumes sample tables are loaded. Query debugging can add time.",
  ),
  wireframing: estimate(
    25,
    45,
    "Sketch two low-fidelity layouts, walk through each flow, and explain one preference.",
    "The estimate assumes a single short flow. More screens or feedback rounds can add time.",
  ),
  "software-testing": estimate(
    25,
    45,
    "Run valid, invalid, and edge-case tests on one sample form and record expected and observed outcomes.",
    "This assumes a working sample form. Setup and defect investigation can add time.",
  ),
  python: null,
  react: null,
} satisfies Record<SkillSlug, Readonly<Effort> | null>);

const dependenciesByRole = {
  "frontend-developer": [
    {
      fromSkillSlug: "html",
      toSkillSlug: "css",
      kind: "recommended-before",
      rationale:
        "Working with markup first gives you a concrete structure to inspect when styling a card at different widths.",
    },
    {
      fromSkillSlug: "html",
      toSkillSlug: "accessibility",
      kind: "recommended-before",
      rationale:
        "Practising labels and controls first makes it easier to check a form’s control names, focus, and keyboard order.",
    },
    {
      fromSkillSlug: "javascript",
      toSkillSlug: "react",
      kind: "recommended-before",
      rationale:
        "Practising a filtering function first helps you isolate the list behavior before wiring it to a React control.",
    },
  ],
  "backend-developer": [],
  "data-analyst": [],
  "product-designer": [],
  "software-tester": [
    {
      fromSkillSlug: "software-testing",
      toSkillSlug: "javascript",
      kind: "recommended-before",
      rationale:
        "Writing expected and observed outcomes first gives you a pattern to reuse when checking the filtering function with different inputs.",
    },
  ],
} as const satisfies RoleDependencies;

// The v1 exercises can use supplied examples. None explicitly depends on completing another exercise.
for (const dependencies of Object.values(dependenciesByRole)) {
  for (const dependency of dependencies) Object.freeze(dependency);
  Object.freeze(dependencies);
}

export const skillSequencePolicyV1 = Object.freeze({
  sequenceVersion: 1,
  planningVersion: 1,
  catalogVersion: careerRoleCatalogV1.version,
  dependenciesByRole: Object.freeze(dependenciesByRole),
  effortBySkill,
} as const);
