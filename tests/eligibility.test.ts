// Run: npm test   (node --experimental-strip-types --test tests/)
// Unit tests for src/lib/eligibility.ts plus golden test students against the
// verified truth table. A change that makes any of these fail changes what a
// real student sees, so fix the code or update the expectation on purpose.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkEligibility, classYearFor, academicYearEnd, familiesForMajor, isEligible } from "../src/lib/eligibility.ts";

const NOV = new Date("2026-11-16T12:00:00Z");
const JUN30 = new Date("2027-06-30T12:00:00Z");
const JUL1 = new Date("2027-07-01T12:00:00Z");
const open = { eligible_schools: [], eligible_majors: [] };

test("academic year rolls over July 1", () => {
  assert.equal(academicYearEnd(JUN30), 2027);
  assert.equal(academicYearEnd(JUL1), 2028);
});

test("class year from graduation year", () => {
  assert.equal(classYearFor(2027, NOV), "senior");
  assert.equal(classYearFor(2026, NOV), "senior"); // already past -> still senior
  assert.equal(classYearFor(2028, NOV), "junior");
  assert.equal(classYearFor(2029, NOV), "sophomore");
  assert.equal(classYearFor(2030, NOV), "freshman");
  assert.equal(classYearFor(2031, NOV), "freshman"); // 4+ years out
});

test("no eligibility row -> never shown", () => {
  assert.equal(checkEligibility({ school: "morehouse" }, null).eligible, false);
});

test("GPA: equal to minimum passes, below fails, stricter minimum wins, null student GPA never excludes", () => {
  assert.equal(checkEligibility({ gpa: 3.0 }, { ...open, min_gpa: 3.0 }).eligible, true);
  assert.equal(checkEligibility({ gpa: 2.99 }, { ...open, min_gpa: 3.0 }).eligible, false);
  assert.equal(checkEligibility({ gpa: 3.2 }, { ...open, min_gpa: 3.0 }, { min_gpa: 3.3 }).eligible, false);
  assert.equal(checkEligibility({ gpa: null }, { ...open, min_gpa: 3.5 }).eligible, true);
});

test("class year restriction; all four years = no restriction", () => {
  assert.equal(checkEligibility({ graduation_year: 2029 }, open, { allowed_class_years: "junior,senior" }, NOV).eligible, false);
  assert.equal(checkEligibility({ graduation_year: 2028 }, open, { allowed_class_years: "junior,senior" }, NOV).eligible, true);
  assert.equal(checkEligibility({ graduation_year: 2030 }, open, { allowed_class_years: "freshman,sophomore,junior,senior" }, NOV).eligible, true);
});

test("gender: Morehouse never sees women-only, Spelman never sees men-only, coed schools see a label", () => {
  const w = { ...open, gender: "female" };
  assert.equal(checkEligibility({ school: "morehouse" }, w).eligible, false);
  assert.equal(checkEligibility({ school: "spelman" }, w).eligible, true);
  const cau = checkEligibility({ school: "clark_atlanta" }, w);
  assert.equal(cau.eligible, true);
  assert.ok(cau.labels.includes("Women only"));
  assert.equal(checkEligibility({ school: "spelman" }, { ...open, gender: "male" }).eligible, false);
  assert.ok(checkEligibility({ school: "morris_brown" }, { ...open, gender: "male" }).labels.includes("Men only"));
});

test("fields of study: family match required, unknown major excluded from field-restricted awards", () => {
  const stem = { ...open, fields: ["stem"] };
  assert.equal(checkEligibility({ major: "Computer Science" }, stem).eligible, true);
  assert.equal(checkEligibility({ major: "Psychology" }, stem).eligible, false);
  assert.equal(checkEligibility({ major: null }, stem).eligible, false);
  assert.equal(checkEligibility({ major: "Undeclared" }, stem).eligible, false);
  assert.equal(checkEligibility({ major: "Psychology" }, { ...open, fields: [] }).eligible, true);
  assert.ok(familiesForMajor("finance").has("finance")); // case-insensitive
});

test("legacy exact major list still works", () => {
  assert.equal(checkEligibility({ major: "biology" }, { ...open, eligible_majors: ["Biology"] }).eligible, true);
});

test("grad-school awards: seniors only, labeled", () => {
  const g = { ...open, enrollment_level: "grad_bound" };
  assert.equal(checkEligibility({ graduation_year: 2028 }, g, {}, NOV).eligible, false);
  const sr = checkEligibility({ graduation_year: 2027 }, g, {}, NOV);
  assert.equal(sr.eligible, true);
  assert.ok(sr.labels.includes("For grad school"));
});

test("already-in-grad-school awards never match undergrads", () => {
  const ge = { ...open, enrollment_level: "grad_enrolled" };
  const sr = checkEligibility({ graduation_year: 2027 }, ge, {}, NOV);
  assert.equal(sr.eligible, false);
  assert.ok(sr.fail.includes("For students already in graduate school"));
  const prof = { ...open, enrollment_level: "professional" };
  assert.equal(checkEligibility({ graduation_year: 2030 }, prof, {}, NOV).eligible, false);
  assert.equal(checkEligibility({ graduation_year: 2027 }, prof, {}, NOV).eligible, false);
});

test("identity: AUC-wide criteria pass silently; uncheckable ones go to 'may qualify' and out of the total", () => {
  const black = checkEligibility({}, { ...open, identity: ["black"] });
  assert.equal(black.mayQualify, false);
  const dis = checkEligibility({}, { ...open, identity: ["disability"] });
  assert.equal(dis.eligible, true);
  assert.equal(dis.mayQualify, true);
  assert.equal(isEligible({}, { ...open, identity: ["low_income"] }), false);
});

test("nomination awards are labeled", () => {
  assert.ok(checkEligibility({}, { ...open, requires_nomination: true }).labels.includes("Needs campus nomination"));
});

test("score: 70 open, +10 per specific criterion, capped at 100", () => {
  assert.equal(checkEligibility({}, open).score, 70);
  assert.equal(checkEligibility({ major: "Physics", gpa: 3.9, graduation_year: 2028, school: "spelman" },
    { ...open, fields: ["physics"], min_gpa: 3, gender: "female", eligible_schools: ["spelman"] },
    { allowed_class_years: "junior" }, NOV).score, 100);
});

// ---- Golden test students against the verified truth table ----------------
type TruthRow = { id: string; name: string; gender?: string; fields?: string[]; enrollment?: string; identity?: string[];
  nomination?: boolean; schools?: string[]; min_gpa?: number; years?: string };
const truth: TruthRow[] = JSON.parse(readFileSync(new URL("./fixtures/scholarship-truth.json", import.meta.url), "utf8")).scholarships;
const asRules = (t: TruthRow) => ({ eligible_schools: t.schools ?? [], eligible_majors: [], min_gpa: t.min_gpa ?? null, gender: t.gender ?? "any",
  fields: t.fields ?? [], enrollment_level: t.enrollment ?? "undergrad", identity: t.identity ?? [], requires_nomination: !!t.nomination });
const shownTo = (student: object) => truth.filter((t) => isEligible(student, asRules(t), { min_gpa: t.min_gpa ?? null, allowed_class_years: t.years ?? null }, NOV)).map((t) => t.name);

test("golden: Morehouse CS senior, 3.7", () => {
  const s = shownTo({ school: "morehouse", major: "Computer Science", gpa: 3.7, graduation_year: 2027 });
  for (const n of ["DOE CSGF 2027-2028", "RevPart STEM 2027", "NIST SURF 2027", "Elie Wiesel Prize in Ethics 2027", "ZNEF General Undergraduate"]) assert.ok(s.includes(n), `should see ${n}`);
  for (const n of ["WTS Strategic Partner Scholarships 2027", "NOAA Hollings", "Boren Scholarship 2027-2028", "Applegate-Jackson-Parks Future Teacher", "Robert Dole Scholarship for Disabled Students"]) assert.ok(!s.includes(n), `should NOT see ${n}`);
});

test("golden: Spelman psychology sophomore, 2.6", () => {
  const s = shownTo({ school: "spelman", major: "Psychology", gpa: 2.6, graduation_year: 2029 });
  for (const n of ["Shape Plus Fitness", "Boren Scholarship 2027-2028", "ZNEF General Undergraduate"]) assert.ok(s.includes(n), `should see ${n}`);
  for (const n of ["RevPart STEM 2027", "Elie Wiesel Prize in Ethics 2027", "NOAA Hollings", "ZNEF HBCU", "DOE CSGF 2027-2028"]) assert.ok(!s.includes(n), `should NOT see ${n}`);
});

test("golden: Clark Atlanta finance junior, 3.1", () => {
  const s = shownTo({ school: "clark_atlanta", major: "Finance", gpa: 3.1, graduation_year: 2028 });
  for (const n of ["GFOA Greathouse 2027", "Spencer Educational Foundation 2027", "ACFE Ritchie-Jennings 2027-2028", "IABA Scholarship 2027-2028", "ZNEF HBCU"]) assert.ok(s.includes(n), `should see ${n}`);
  for (const n of ["Beinecke Scholarship 2027", "RevPart STEM 2027", "AMS Senior Named 2027"]) assert.ok(!s.includes(n), `should NOT see ${n}`);
});

test("golden: Morehouse never sees a women-only award", () => {
  for (const major of ["Civil Engineering", "Political Science", "Computer Science"]) {
    const s = shownTo({ school: "morehouse", major, gpa: 4.0, graduation_year: 2028 });
    assert.ok(!s.includes("WTS Strategic Partner Scholarships 2027"));
  }
});
