import "server-only";

const sources = {
  mdnFrontend: {
    title: "MDN Core learning modules",
    url: "https://developer.mozilla.org/en-US/docs/Learn_web_development/Core",
  },
  mdnBackend: {
    title: "MDN Introduction to the server side",
    url: "https://developer.mozilla.org/en-US/docs/Learn_web_development/Extensions/Server-side/First_steps/Introduction",
  },
  react: { title: "React Quick Start", url: "https://react.dev/learn" },
  git: {
    title: "Pro Git: About Version Control",
    url: "https://git-scm.com/book/en/v2/Getting-Started-About-Version-Control",
  },
  dataAnalyst: {
    title: "UK Government Digital and Data: Data analyst",
    url: "https://understand-digital-data-roles-skills.service.gov.uk/role/data-analyst/",
  },
  sql: {
    title: "Microsoft Learn: Query relational data in Azure",
    url: "https://learn.microsoft.com/en-us/training/modules/query-relational-data/",
  },
  pandas: {
    title: "pandas getting started tutorials",
    url: "https://pandas.pydata.org/docs/getting_started/intro_tutorials/",
  },
  interactionDesign: {
    title: "UK Government Digital and Data: Interaction designer",
    url: "https://understand-digital-data-roles-skills.service.gov.uk/role/interaction-designer/",
  },
  qualityAssurance: {
    title:
      "U.S. Bureau of Labor Statistics: Software Developers, Quality Assurance Analysts, and Testers",
    url: "https://www.bls.gov/ooh/computer-and-information-technology/software-developers.htm",
  },
  browserTesting: {
    title: "Playwright Test documentation",
    url: "https://playwright.dev/docs/intro",
  },
} as const;

type SourceId = keyof typeof sources;
type RoleSkill = {
  readonly skillSlug: string;
  readonly priority: "core" | "supporting";
  readonly rationale: string;
  readonly source: SourceId;
};
type CareerRoleDefinition = {
  readonly roleSlug: string;
  readonly label: string;
  readonly description: string;
  readonly responsibilities: readonly string[];
  readonly roleSource: SourceId;
  readonly assumption: string;
  readonly skills: readonly RoleSkill[];
};

// Keep published versions stable. Changes to mappings, priorities or rationale belong in a new version.
export const careerRoleCatalogV1 = {
  version: 1,
  basis: "saarthi-curated-learning-guidance",
  priorityMeaning: {
    core: "Prioritize early for the selected learning path.",
    supporting: "Useful in some workflows or as a follow-on learning topic.",
  },
  sources,
  roles: [
    {
      roleSlug: "frontend-developer",
      label: "Frontend Developer",
      description: "Builds the browser-facing parts of websites and web applications.",
      responsibilities: [
        "Turn interface designs into responsive pages and interactive components.",
        "Check keyboard interaction and fix usability issues across devices.",
      ],
      roleSource: "mdnFrontend",
      assumption:
        "This path focuses on web interfaces and uses React as one framework example.",
      skills: [
        {
          skillSlug: "html",
          priority: "core",
          rationale: "Semantic markup gives pages and forms a meaningful structure.",
          source: "mdnFrontend",
        },
        {
          skillSlug: "css",
          priority: "core",
          rationale:
            "CSS controls visual styles and layouts that adapt to different screen sizes.",
          source: "mdnFrontend",
        },
        {
          skillSlug: "javascript",
          priority: "core",
          rationale:
            "JavaScript connects user events with interactive behavior in the browser.",
          source: "mdnFrontend",
        },
        {
          skillSlug: "accessibility",
          priority: "core",
          rationale:
            "Accessible markup and controls support keyboard and assistive technology use.",
          source: "mdnFrontend",
        },
        {
          skillSlug: "react",
          priority: "supporting",
          rationale:
            "React offers practice composing reusable UI components and managing their state.",
          source: "react",
        },
        {
          skillSlug: "git",
          priority: "supporting",
          rationale:
            "Git helps teammates review changes and trace regressions in interface code.",
          source: "mdnFrontend",
        },
      ],
    },
    {
      roleSlug: "backend-developer",
      label: "Backend Developer",
      description:
        "Builds and maintains the server-side behavior and data access behind applications.",
      responsibilities: [
        "Implement request handlers and validate inputs before reading or writing data.",
        "Maintain application data access and test business rules and failure paths.",
      ],
      roleSource: "mdnBackend",
      assumption:
        "This path uses a relational web application and JavaScript for its examples. Python is another language path.",
      skills: [
        {
          skillSlug: "javascript",
          priority: "core",
          rationale:
            "A server-side JavaScript runtime lets learners implement request handlers and application rules.",
          source: "mdnBackend",
        },
        {
          skillSlug: "sql",
          priority: "core",
          rationale:
            "SQL lets applications query and update records in relational databases.",
          source: "sql",
        },
        {
          skillSlug: "python",
          priority: "supporting",
          rationale:
            "Python offers an alternative way to implement server behavior using a web framework.",
          source: "mdnBackend",
        },
        {
          skillSlug: "software-testing",
          priority: "supporting",
          rationale:
            "Tests check server behavior when inputs are valid, invalid or incomplete.",
          source: "qualityAssurance",
        },
        {
          skillSlug: "git",
          priority: "supporting",
          rationale:
            "Version history helps developers review service changes and trace the cause of regressions.",
          source: "git",
        },
      ],
    },
    {
      roleSlug: "data-analyst",
      label: "Data Analyst",
      description:
        "Uses data to answer questions and communicate findings to decision-makers.",
      responsibilities: [
        "Extract, clean and compare datasets to answer a defined question.",
        "Share findings in reports or visualizations and explain limitations in the data.",
      ],
      roleSource: "dataAnalyst",
      assumption:
        "This path focuses on tabular data. Spreadsheets, statistics and visualization are relevant but have no skill entries in this release.",
      skills: [
        {
          skillSlug: "sql",
          priority: "core",
          rationale:
            "SQL joins and summarizes records to answer questions using relational data.",
          source: "sql",
        },
        {
          skillSlug: "python",
          priority: "supporting",
          rationale:
            "Python libraries such as pandas help make data cleaning and summaries repeatable.",
          source: "pandas",
        },
      ],
    },
    {
      roleSlug: "product-designer",
      label: "Product Designer",
      description: "Designs how people navigate and use digital product features.",
      responsibilities: [
        "Sketch flows and prototype interfaces to explore how people might complete a task.",
        "Iterate on designs using research findings, feedback and accessibility considerations.",
      ],
      roleSource: "interactionDesign",
      assumption:
        "Digital interaction design informs this product-design path. Research and visual design have no skill entries in this release.",
      skills: [
        {
          skillSlug: "wireframing",
          priority: "core",
          rationale:
            "Low-fidelity layouts help teams compare flows and discuss information hierarchy early.",
          source: "interactionDesign",
        },
        {
          skillSlug: "accessibility",
          priority: "core",
          rationale:
            "Designing with access needs in mind helps the team anticipate barriers in common flows.",
          source: "interactionDesign",
        },
      ],
    },
    {
      roleSlug: "software-tester",
      label: "Software Tester",
      description:
        "Checks software behavior and communicates defects and quality risks to the team.",
      responsibilities: [
        "Design and run test cases covering expected behavior and edge cases.",
        "Record reproducible defects and check fixes with targeted regression testing.",
      ],
      roleSource: "qualityAssurance",
      assumption:
        "This path starts with test design and defect reporting. Browser automation and database checks depend on the application being tested.",
      skills: [
        {
          skillSlug: "software-testing",
          priority: "core",
          rationale:
            "Test case design and clear defect reports make findings reproducible.",
          source: "qualityAssurance",
        },
        {
          skillSlug: "javascript",
          priority: "supporting",
          rationale:
            "JavaScript can automate repeatable browser checks for important user flows.",
          source: "browserTesting",
        },
        {
          skillSlug: "sql",
          priority: "supporting",
          rationale:
            "SQL queries help check expected test records in approved environments.",
          source: "sql",
        },
      ],
    },
  ] as const satisfies readonly CareerRoleDefinition[],
} as const;

export function getCareerRoleDefinition(roleSlug: string) {
  return careerRoleCatalogV1.roles.find((role) => role.roleSlug === roleSlug) ?? null;
}

// Use the canonical seed catalog in tests so checking a release needs no live database.
export function validateCareerRoleReferences(
  roles: readonly CareerRoleDefinition[],
  knownRoles: ReadonlyMap<string, string>,
  knownSkillSlugs: ReadonlySet<string>,
) {
  const seenRoles = new Set<string>();
  for (const role of roles) {
    if (seenRoles.has(role.roleSlug))
      throw new Error(`Duplicate role: ${role.roleSlug}`);
    seenRoles.add(role.roleSlug);
    const label = knownRoles.get(role.roleSlug);
    if (label === undefined) throw new Error(`Unknown role: ${role.roleSlug}`);
    if (label !== role.label) throw new Error(`Role label mismatch: ${role.roleSlug}`);

    const seenSkills = new Set<string>();
    for (const { skillSlug } of role.skills) {
      if (!knownSkillSlugs.has(skillSlug)) {
        throw new Error(`Unknown skill for ${role.roleSlug}: ${skillSlug}`);
      }
      if (seenSkills.has(skillSlug)) {
        throw new Error(`Duplicate skill for ${role.roleSlug}: ${skillSlug}`);
      }
      seenSkills.add(skillSlug);
    }
  }

  for (const roleSlug of knownRoles.keys()) {
    if (!seenRoles.has(roleSlug))
      throw new Error(`Missing role definition: ${roleSlug}`);
  }
}
