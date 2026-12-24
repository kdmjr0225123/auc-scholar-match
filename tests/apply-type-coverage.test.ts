import test from "node:test";
import assert from "node:assert/strict";
import { summarizeApplyTypes } from "../src/lib/applyTypeCoverage.ts";

const row = (id: string, apply_type: string | null, extra = {}) =>
  ({ id, name: id, apply_type, ...extra });

test("counts canonical, unknown, and other values separately", () => {
  const c = summarizeApplyTypes([
    row("a", "direct_form"), row("b", "account_required"),
    row("c", null), row("d", ""), row("e", "Direct_Form"),
  ]);
  assert.equal(c.total, 5);
  assert.equal(c.directForm, 1); assert.equal(c.accountRequired, 1);
  assert.equal(c.unknown, 2); assert.deepEqual(c.other, { Direct_Form: 1 });
  assert.equal(c.classifiedPct, 40);
});
test("quick ceiling excludes essay-demoted direct forms", () => {
  const c = summarizeApplyTypes([
    row("a", "direct_form"),
    row("b", "direct_form", { description: "Submit a 500-word essay." }),
  ]);
  assert.equal(c.quickCeiling, 1); assert.equal(c.essayDemoted, 1);
});
test("queue is unknown+other, deadline asc, nulls last; empty catalog is 0%", () => {
  const c = summarizeApplyTypes([
    row("late", null, { deadline: "2027-06-01" }),
    row("none", null), row("soon", "weird", { deadline: "2027-01-01" }),
    row("ok", "direct_form", { deadline: "2026-01-01" }),
  ]);
  assert.deepEqual(c.unknownQueue.map((r) => r.id), ["soon", "late", "none"]);
  assert.equal(summarizeApplyTypes([]).classifiedPct, 0);
});
