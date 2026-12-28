import { test } from "node:test";
import assert from "node:assert/strict";
import { formatGpa, parseGpa } from "../src/lib/gpa.ts";
import { checkEligibility } from "../src/lib/eligibility.ts";

test("a transcript GPA survives being typed and shown", () => {
  for (const [typed, n, shown] of [["3.25", 3.25, "3.25"], ["3", 3, "3.0"], ["4.0", 4, "4.0"], ["2.50", 2.5, "2.5"], [" 3.07 ", 3.07, "3.07"]] as const) {
    assert.equal(parseGpa(typed), n);
    assert.equal(formatGpa(n), shown);
  }
});

test("anything that isn't a GPA from 0 to 4 is refused", () => {
  for (const bad of ["", " ", ".", "4.01", "5", "3.255", "-1", "abc", "3.2.1"]) assert.equal(parseGpa(bad), null, bad);
});

test("cutoffs keep their second decimal", () => {
  const rules = { min_gpa: 3.25 };
  assert.deepEqual(checkEligibility({ gpa: 3.25 }, rules).pass, ["GPA 3.25 meets 3.25 minimum"]);
  assert.deepEqual(checkEligibility({ gpa: 3.2 }, rules).fail, ["Requires 3.25 GPA"]);
});
