import { expect, it } from "vitest";
import { academicStatusOptions, compatibleAcademicStatus } from "./choices";
import { parseOnboardingForm } from "./validation";

it("rejects a submitted academic year outside the selected program's options", () => {
  const form = new FormData();
  form.set("step", "1");
  form.set("educationLevel", "postgraduate");
  form.set("program", "MCA");
  form.set("academicStatus", "year-3");
  const invalid = parseOnboardingForm(form);
  expect(invalid.success).toBe(false);
  if (!invalid.success)
    expect(invalid.error.issues[0]?.path).toEqual(["academicStatus"]);
  form.set("academicStatus", "graduated");
  expect(parseOnboardingForm(form).success).toBe(true);
});

it.each([
  ["undergraduate", "B.Tech / B.E.", ["year-1", "year-2", "year-3", "year-4"]],
  ["undergraduate", "BCA", ["year-1", "year-2", "year-3"]],
  ["undergraduate", "B.Sc.", ["year-1", "year-2", "year-3"]],
  ["undergraduate", "B.Com.", ["year-1", "year-2", "year-3"]],
  ["undergraduate", "B.A.", ["year-1", "year-2", "year-3"]],
  ["undergraduate", "BBA", ["year-1", "year-2", "year-3"]],
  ["postgraduate", "MCA", ["year-1", "year-2"]],
  ["postgraduate", "M.Tech / M.E.", ["year-1", "year-2"]],
  ["postgraduate", "MBA", ["year-1", "year-2"]],
  ["diploma", "Diploma", ["year-1", "year-2", "year-3"]],
  ["diploma", "Polytechnic", ["year-1", "year-2", "year-3"]],
  ["diploma", "Technical Diploma", ["year-1", "year-2", "year-3"]],
] as const)(
  "limits %s %s to its available years and graduation",
  (level, program, years) => {
    expect(academicStatusOptions(level, program).map(([value]) => value)).toEqual([
      ...years,
      "graduated",
    ]);
  },
);

it("retains compatible saved values and clears years that do not fit the selected program", () => {
  expect(compatibleAcademicStatus("undergraduate", "B.Tech / B.E.", "year-4")).toBe(
    "year-4",
  );
  expect(compatibleAcademicStatus("undergraduate", "BCA", "year-4")).toBe("");
  expect(compatibleAcademicStatus("postgraduate", "MCA", "year-2")).toBe("year-2");
  expect(compatibleAcademicStatus("postgraduate", "MBA", "graduated")).toBe(
    "graduated",
  );
});

it("retains the existing fallback for other and unlisted qualifications", () => {
  expect(compatibleAcademicStatus("other", "BCA", "year-5-plus")).toBe("year-5-plus");
  expect(compatibleAcademicStatus("undergraduate", "Other", "year-4")).toBe("year-4");
  expect(compatibleAcademicStatus("postgraduate", "M.Sc.", "graduated")).toBe(
    "graduated",
  );
  expect(
    compatibleAcademicStatus("undergraduate", "Legacy program", "year-5-plus"),
  ).toBe("year-5-plus");
});
