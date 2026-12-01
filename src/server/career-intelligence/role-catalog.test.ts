import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { describe, expect, it, vi } from "vitest";
import { careerRoles, skills } from "@/server/db/schema/student";
import {
  careerRoleCatalogV1,
  getCareerRoleDefinition,
  validateCareerRoleReferences,
} from "./role-catalog";

vi.mock("server-only", () => ({}));

describe("career role intelligence catalog v1", () => {
  it("matches all seeded roles and references the existing skill slugs", async () => {
    const local = new PGlite();
    try {
      const db = drizzle({ client: local });
      await migrate(db, { migrationsFolder: "drizzle" });
      const roleRows = await db.select().from(careerRoles);
      const skillRows = await db.select().from(skills);
      expect(roleRows).toHaveLength(5);
      expect(skillRows).toHaveLength(10);
      validateCareerRoleReferences(
        careerRoleCatalogV1.roles,
        new Map(roleRows.map(({ slug, label }) => [slug, label])),
        new Set(skillRows.map(({ slug }) => slug)),
      );
    } finally {
      await local.close();
    }
  }, 30_000);

  it("exposes a stable version, Task 1 slug lookups and safe misses", () => {
    expect(careerRoleCatalogV1.version).toBe(1);
    expect(careerRoleCatalogV1.basis).toBe("saarthi-curated-learning-guidance");
    expect(getCareerRoleDefinition("frontend-developer")?.label).toBe(
      "Frontend Developer",
    );
    expect(getCareerRoleDefinition("data-analyst")?.label).toBe("Data Analyst");
    expect(getCareerRoleDefinition("unknown")).toBeNull();
    expect(getCareerRoleDefinition("__proto__")).toBeNull();
  });

  it("rejects missing references, label drift and duplicates", () => {
    const role = careerRoleCatalogV1.roles[0];
    const knownRoles = new Map([[role.roleSlug, role.label]]);
    const knownSkills = new Set<string>(role.skills.map(({ skillSlug }) => skillSlug));
    expect(() => validateCareerRoleReferences([role], new Map(), knownSkills)).toThrow(
      "Unknown role: frontend-developer",
    );
    expect(() => validateCareerRoleReferences([], knownRoles, knownSkills)).toThrow(
      "Missing role definition: frontend-developer",
    );
    expect(() => validateCareerRoleReferences([role], knownRoles, new Set())).toThrow(
      "Unknown skill for frontend-developer: html",
    );
    expect(() =>
      validateCareerRoleReferences(
        [role],
        new Map([[role.roleSlug, "Stale label"]]),
        knownSkills,
      ),
    ).toThrow("Role label mismatch: frontend-developer");
    expect(() =>
      validateCareerRoleReferences([role, role], knownRoles, knownSkills),
    ).toThrow("Duplicate role: frontend-developer");
    expect(() =>
      validateCareerRoleReferences(
        [{ ...role, skills: [...role.skills, role.skills[0]] }],
        knownRoles,
        knownSkills,
      ),
    ).toThrow("Duplicate skill for frontend-developer: html");
  });

  it("records expected priorities and a rationale and source for every mapping", () => {
    const { roles, sources } = careerRoleCatalogV1;
    expect(
      Object.fromEntries(
        roles.map((role) => [
          role.roleSlug,
          Object.fromEntries(
            role.skills.map(({ skillSlug, priority }) => [skillSlug, priority]),
          ),
        ]),
      ),
    ).toEqual({
      "frontend-developer": {
        html: "core",
        css: "core",
        javascript: "core",
        accessibility: "core",
        react: "supporting",
        git: "supporting",
      },
      "backend-developer": {
        javascript: "core",
        sql: "core",
        python: "supporting",
        "software-testing": "supporting",
        git: "supporting",
      },
      "data-analyst": { sql: "core", python: "supporting" },
      "product-designer": { wireframing: "core", accessibility: "core" },
      "software-tester": {
        "software-testing": "core",
        javascript: "supporting",
        sql: "supporting",
      },
    });

    for (const role of roles) {
      expect(role.description.trim()).not.toBe("");
      expect(role.responsibilities.length).toBeGreaterThan(0);
      expect(role.assumption.trim()).not.toBe("");
      expect(sources[role.roleSource].url).toMatch(/^https:\/\//);
      for (const mapping of role.skills) {
        expect(mapping.rationale.trim()).not.toBe("");
        expect(sources[mapping.source].url).toMatch(/^https:\/\//);
      }
    }
  });
});
