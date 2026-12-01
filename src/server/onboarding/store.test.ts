import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { programOptions } from "@/features/onboarding/choices";
import { parseOnboardingForm } from "@/features/onboarding/validation";
import { user } from "../db/schema/auth";
import {
  loadStudentOnboarding,
  readOnboardingProgress,
  saveStudentOnboarding,
} from "./store";

vi.mock("server-only", () => ({}));

const academic = {
  step: "1",
  educationLevel: "undergraduate",
  program: "Computer Science",
  academicStatus: "year-3",
} as const;
const career = {
  step: "2",
  targetRole: "frontend-developer",
  interests: ["data-analyst"],
} as const;

describe("onboarding against disposable PostgreSQL", () => {
  const local = new PGlite();
  const db = drizzle({ client: local });

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: "drizzle" });
    await db.insert(user).values(
      ["resume", "incomplete", "alice", "bob", "constraints", "program"].map((id) => ({
        id,
        name: "Synthetic student",
        email: `${id}@example.test`,
        emailVerified: true,
      })),
    );
  }, 30_000);

  afterAll(() => local.close());

  it("restores a legacy program only for its saved level and persists a listed degree or custom qualification", async () => {
    const id = "program";
    const cases = [
      ["undergraduate", "Computer Science", "year-3"],
      ["postgraduate", "M.Tech / M.E.", "year-2"],
      ["other", "Professional qualification", "year-5-plus"],
    ] as const;
    for (const [educationLevel, program, academicStatus] of cases) {
      const form = new FormData();
      for (const [key, value] of Object.entries({
        ...academic,
        educationLevel,
        program,
        academicStatus,
      })) {
        form.set(key, value);
      }
      const parsed = parseOnboardingForm(form);
      expect(parsed.success).toBe(true);
      if (!parsed.success) throw parsed.error;
      expect(await saveStudentOnboarding(db, id, parsed.data)).toEqual({ ok: true });
      const { profile } = await loadStudentOnboarding(db, id);
      expect(profile).toMatchObject({
        educationLevel,
        program,
        academicStatus,
        completedStep: 1,
      });
      const options = programOptions(educationLevel, profile);
      if (educationLevel === "other") {
        expect(options).toEqual([]);
      } else {
        expect(options.filter((option) => option === program)).toHaveLength(1);
      }
      expect(programOptions("diploma", profile)).not.toContain(program);
    }
  });

  it("applies the catalog migration and resumes from each saved step", async () => {
    const id = "resume";
    expect(await readOnboardingProgress(db, id)).toBe(0);
    const initial = await loadStudentOnboarding(db, id);
    expect(initial.roles).toHaveLength(5);
    expect(initial.skills).toHaveLength(10);
    expect(await saveStudentOnboarding(db, id, academic)).toEqual({ ok: true });
    expect(await readOnboardingProgress(db, id)).toBe(1);
    expect((await loadStudentOnboarding(db, id)).profile?.program).toBe(
      academic.program,
    );
    expect(
      await saveStudentOnboarding(db, id, {
        ...career,
        interests: [...career.interests],
      }),
    ).toEqual({ ok: true });
    expect(await readOnboardingProgress(db, id)).toBe(2);
    expect(await loadStudentOnboarding(db, id)).toMatchObject({
      targetRole: "frontend-developer",
      interests: ["data-analyst"],
    });
    expect(
      await saveStudentOnboarding(db, id, { step: "3", selection: { mode: "skip" } }),
    ).toEqual({ ok: true });
    const completed = await loadStudentOnboarding(db, id);
    expect(completed.profile).toMatchObject({ completedStep: 3, skillsSkipped: true });
    expect(completed.ratings).toEqual([]);
  });

  it("refuses out-of-order saves and rolls forward only for valid catalog selections", async () => {
    const id = "incomplete";
    expect((await saveStudentOnboarding(db, id, { ...career, interests: [] })).ok).toBe(
      false,
    );
    expect(await readOnboardingProgress(db, id)).toBe(0);
    await saveStudentOnboarding(db, id, academic);
    expect(
      (await saveStudentOnboarding(db, id, { step: "3", selection: { mode: "skip" } }))
        .ok,
    ).toBe(false);
    expect(
      (
        await saveStudentOnboarding(db, id, {
          ...career,
          targetRole: "not-a-role",
          interests: [],
        })
      ).ok,
    ).toBe(false);
    expect(await readOnboardingProgress(db, id)).toBe(1);
    await saveStudentOnboarding(db, id, { ...career, interests: [] });
    expect(
      (
        await saveStudentOnboarding(db, id, {
          step: "3",
          selection: {
            mode: "rate",
            ratings: [{ skillSlug: "not-a-skill", confidence: 3 }],
          },
        })
      ).ok,
    ).toBe(false);
    expect(await readOnboardingProgress(db, id)).toBe(2);
  });

  it("scopes progress, interests, targets, and skill replacements to the supplied owner", async () => {
    for (const id of ["alice", "bob"]) {
      await saveStudentOnboarding(db, id, {
        ...academic,
        program: id === "alice" ? "Program A" : "Program B",
      });
      await saveStudentOnboarding(db, id, {
        ...career,
        targetRole: id === "alice" ? "frontend-developer" : "backend-developer",
        interests: [id === "alice" ? "data-analyst" : "software-tester"],
      });
      await saveStudentOnboarding(db, id, {
        step: "3",
        selection: {
          mode: "rate",
          ratings: [{ skillSlug: "html", confidence: id === "alice" ? 4 : 1 }],
        },
      });
    }
    await saveStudentOnboarding(db, "alice", {
      ...career,
      interests: ["product-designer"],
    });
    await saveStudentOnboarding(db, "alice", {
      step: "3",
      selection: { mode: "skip" },
    });
    expect(await loadStudentOnboarding(db, "alice")).toMatchObject({
      interests: ["product-designer"],
      ratings: [],
    });
    expect(await loadStudentOnboarding(db, "bob")).toMatchObject({
      profile: { program: "Program B", completedStep: 3, skillsSkipped: false },
      targetRole: "backend-developer",
      interests: ["software-tester"],
      ratings: [{ skillSlug: "html", confidence: 1 }],
    });
  });

  it("enforces completion consistency and skill rating range in PostgreSQL", async () => {
    await saveStudentOnboarding(db, "constraints", academic);
    await expect(
      local.query("UPDATE student_profiles SET completed_step = 3 WHERE user_id = $1", [
        "constraints",
      ]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      local.query("INSERT INTO student_self_reported_skills VALUES ($1, $2, $3)", [
        "constraints",
        "html",
        5,
      ]),
    ).rejects.toMatchObject({ code: "23514" });
  });
});

describe("onboarding server form validation", () => {
  function form(fields: [string, string][]) {
    const data = new FormData();
    for (const [key, value] of fields) data.append(key, value);
    return data;
  }

  it("rejects invalid education, missing target, invalid ratings and incomplete saves", () => {
    expect(
      parseOnboardingForm(
        form([
          ["step", "1"],
          ["program", "   "],
        ]),
      ).success,
    ).toBe(false);
    expect(parseOnboardingForm(form([["step", "2"]])).success).toBe(false);
    expect(
      parseOnboardingForm(
        form([
          ["step", "3"],
          ["mode", "rate"],
        ]),
      ).success,
    ).toBe(false);
    expect(
      parseOnboardingForm(
        form([
          ["step", "3"],
          ["skill.html", "5"],
        ]),
      ).success,
    ).toBe(false);
    expect(
      parseOnboardingForm(
        form([
          ["step", "3"],
          ["skill.html", "1"],
          ["skill.html", "2"],
        ]),
      ).success,
    ).toBe(false);
  });

  it("ignores caller-supplied ownership and tolerates only an explicit skip", () => {
    const result = parseOnboardingForm(
      form([
        ["step", "3"],
        ["mode", "skip"],
        ["userId", "another-student"],
      ]),
    );
    expect(result).toMatchObject({
      success: true,
      data: { step: "3", selection: { mode: "skip" } },
    });
    if (result.success) expect(Object.hasOwn(result.data, "userId")).toBe(false);
  });
});
