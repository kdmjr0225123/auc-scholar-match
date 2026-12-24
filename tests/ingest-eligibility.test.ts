// Run: npm test
// Ingest-time classification: the AI's read of a sponsor page -> eligibility_rules.
// Fail-closed: anything unclear must HOLD, never promote open-to-everyone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyEligibility } from "../supabase/functions/_shared/ingest-eligibility.ts";
import { checkEligibility, isEligible } from "../src/lib/eligibility.ts";

const NOV = new Date("2026-12-07T12:00:00Z");
const base = { gender: "any", fields: [], class_years: [], enrollment_level: "undergrad", min_gpa: null, identity: [], schools: [], uncf_members_only: false, requires_nomination: false, confidence: "high" };

test("missing or malformed AI output holds", () => {
  assert.ok(classifyEligibility(undefined).holdReasons.length > 0);
  assert.ok(classifyEligibility(null).holdReasons.length > 0);
  assert.ok(classifyEligibility("open to all").holdReasons.length > 0);
  assert.ok(classifyEligibility({ ...base, fields: "stem" }).holdReasons.length > 0);
});

test("low confidence holds", () => {
  assert.match(classifyEligibility({ ...base, confidence: "low" }).holdReasons.join(), /low confidence/);
  assert.equal(classifyEligibility({ ...base, confidence: "medium" }).holdReasons.length, 0);
});

test("open-to-all classifies cleanly", () => {
  const c = classifyEligibility(base);
  assert.deepEqual(c.holdReasons, []);
  assert.deepEqual(c.rules, { gender: "any", fields: [], enrollment_level: "undergrad", identity: [], requires_nomination: false, min_gpa: null, eligible_schools: [] });
  assert.equal(c.allowed_class_years, null);
  assert.equal(c.summary, "open to all AUC undergrads");
});

test("gender: synonyms map, unknown holds", () => {
  assert.equal(classifyEligibility({ ...base, gender: "Women" }).rules.gender, "female");
  assert.equal(classifyEligibility({ ...base, gender: "male" }).rules.gender, "male");
  assert.ok(classifyEligibility({ ...base, gender: "nonbinary" }).holdReasons.length > 0);
});

test("fields: known families kept, all-unknown holds, 'any' = open", () => {
  assert.deepEqual(classifyEligibility({ ...base, fields: ["STEM", "nursing_xyz"] }).rules.fields, ["stem"]);
  assert.ok(classifyEligibility({ ...base, fields: ["aviation"] }).holdReasons.length > 0);
  assert.deepEqual(classifyEligibility({ ...base, fields: ["any"] }).rules.fields, []);
});

test("class years: stricter of scraper and page; disagreement holds", () => {
  assert.equal(classifyEligibility({ ...base, class_years: ["junior", "senior"] }, { allowed_class_years: ["senior"] }).allowed_class_years, "senior");
  assert.equal(classifyEligibility({ ...base, class_years: [] }, { allowed_class_years: ["junior", "senior"] }).allowed_class_years, "junior,senior");
  assert.equal(classifyEligibility({ ...base, class_years: ["freshman", "sophomore", "junior", "senior"] }).allowed_class_years, null);
  assert.ok(classifyEligibility({ ...base, class_years: ["freshman"] }, { allowed_class_years: ["senior"] }).holdReasons.length > 0);
});

test("grad-bound forces seniors", () => {
  const c = classifyEligibility({ ...base, enrollment_level: "grad_bound" });
  assert.equal(c.rules.enrollment_level, "grad_bound");
  assert.equal(c.allowed_class_years, "senior");
});

test("enrollment: ambiguous 'graduate' fails closed to grad_enrolled, never grad_bound", () => {
  for (const lvl of ["graduate", "grad", "doctoral", "grad_enrolled"]) {
    const c = classifyEligibility({ ...base, enrollment_level: lvl });
    assert.equal(c.rules.enrollment_level, "grad_enrolled", lvl);
    assert.notEqual(c.allowed_class_years, "senior", lvl);
    assert.match(c.summary, /grad-enrolled/);
  }
  const prof = classifyEligibility({ ...base, enrollment_level: "professional" });
  assert.equal(prof.rules.enrollment_level, "professional");
  assert.match(prof.summary, /professional-program/);
  // Explicit grad_bound is preserved (seniors heading to grad school).
  assert.equal(classifyEligibility({ ...base, enrollment_level: "grad_bound" }).rules.enrollment_level, "grad_bound");
});

test("GPA: stricter wins, out-of-range holds", () => {
  assert.equal(classifyEligibility({ ...base, min_gpa: 3.0 }, { min_gpa: 2.5 }).rules.min_gpa, 3.0);
  assert.equal(classifyEligibility({ ...base, min_gpa: null }, { min_gpa: "3.2" }).rules.min_gpa, 3.2);
  assert.ok(classifyEligibility({ ...base, min_gpa: 85 }).holdReasons.length > 0);
});

test("identity: unknown tags kept, citizenship dropped", () => {
  const c = classifyEligibility({ ...base, identity: ["first-generation", "Achieve Atlanta Scholar", "us_citizen"] });
  assert.deepEqual(c.rules.identity, ["first_generation", "achieve_atlanta_scholar"]);
});

test("schools: UNCF-members-only excludes Morris Brown; non-AUC named schools hold", () => {
  assert.deepEqual(classifyEligibility({ ...base, uncf_members_only: true }).rules.eligible_schools, ["morehouse", "spelman", "clark_atlanta"]);
  assert.deepEqual(classifyEligibility({ ...base, schools: ["spelman", "morris_brown"], uncf_members_only: true }).rules.eligible_schools, ["spelman"]);
  assert.ok(classifyEligibility({ ...base, schools: ["howard"] }).holdReasons.length > 0);
});

// The Dec 4 incident: Achieve Atlanta Completion Grant went live open to everyone.
test("Achieve Atlanta-style award lands in 'may qualify', seniors only, not in $ total", () => {
  const c = classifyEligibility({ ...base, class_years: ["senior"], min_gpa: 2.0, identity: ["program_member"] });
  assert.deepEqual(c.holdReasons, []);
  const schol = { min_gpa: c.rules.min_gpa, allowed_class_years: c.allowed_class_years };
  const senior = { school: "morehouse", gpa: 3.1, major: "Finance", graduation_year: 2027 };
  const r = checkEligibility(senior, c.rules, schol, NOV);
  assert.equal(r.eligible, true);
  assert.equal(r.mayQualify, true);
  assert.equal(isEligible(senior, c.rules, schol, NOV), false); // not counted in $
  assert.equal(checkEligibility({ ...senior, graduation_year: 2029 }, c.rules, schol, NOV).eligible, false);
});

test("women-only STEM award never reaches a Morehouse student", () => {
  const c = classifyEligibility({ ...base, gender: "female", fields: ["stem"] });
  assert.equal(checkEligibility({ school: "morehouse", major: "Computer Science" }, c.rules).eligible, false);
  assert.equal(checkEligibility({ school: "spelman", major: "Computer Science" }, c.rules).eligible, true);
  assert.equal(checkEligibility({ school: "spelman", major: "English" }, c.rules).eligible, false);
});
