import test from "node:test";
import assert from "node:assert/strict";
import { previewMatches } from "../src/lib/invitePreview.ts";
import { checkEligibility } from "../src/lib/eligibility.ts";

const now = new Date("2027-01-13T12:00:00Z");
const student = { school: "morehouse", major: "Finance", graduation_year: 2028 };
const award = (rules: object | null, extra: object = {}) => ({ award_amount: 1000, rules, ...extra });

test("preview: keeps awards with no GPA minimum or a minimum up to 2.8, drops higher ones", () => {
  const r = previewMatches(student, [award({}), award({ min_gpa: 2.5 }), award({ min_gpa: 2.8 }), award({ min_gpa: 3.0 }), award({}, { min_gpa: 3.5 })], now);
  assert.deepEqual(r, { count: 3, total: 3000 });
});

test("preview: never promises awards the student can't get or we can't check", () => {
  const r = previewMatches(student, [
    award(null), award({ gender: "female" }), award({ fields: ["health"] }), award({ eligible_schools: ["spelman"] }),
    award({ identity: ["low_income"] }), award({ requires_nomination: true }), award({}, { allowed_class_years: "senior" }),
  ], now);
  assert.deepEqual(r, { count: 0, total: 0 });
});

test("preview: an unknown major still gets the general awards", () => {
  const r = previewMatches({ ...student, major: null }, [award({}), award({ fields: ["finance"] })], now);
  assert.equal(r.count, 1);
});

test("preview: missing award amounts count as a match but add no money", () => {
  assert.deepEqual(previewMatches(student, [{ award_amount: null, rules: {} }], now), { count: 1, total: 0 });
});

test("majors: the old sign-up spelling 'Pre-Med' matches health awards like 'Pre-Medicine'", () => {
  for (const major of ["Pre-Med", "Pre-Medicine"]) {
    assert.equal(checkEligibility({ school: "spelman", major, graduation_year: 2028, gpa: 3.5 }, { fields: ["health"] }, {}, now).eligible, true, major);
  }
});
