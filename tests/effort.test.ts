import test from "node:test";
import assert from "node:assert/strict";
import {
  effortScore,
  effortTier,
  isQuickWin,
  selectQuickWins,
  sortMatches,
} from "../src/lib/effort.ts";

test("direct_form is quick, account_required is involved", () => {
  assert.equal(effortScore({ apply_type: "direct_form" }), 0);
  assert.equal(effortTier({ apply_type: "direct_form" }), "quick");
  assert.equal(isQuickWin({ apply_type: "direct_form" }), true);
  assert.equal(effortTier({ apply_type: "account_required" }), "involved");
  assert.equal(isQuickWin({ apply_type: "account_required" }), false);
});

test("unknown apply_type is standard, never quick", () => {
  for (const s of [{}, { apply_type: null }, { apply_type: "something_new" }]) {
    assert.equal(effortTier(s), "standard");
    assert.equal(isQuickWin(s), false);
  }
});

test("nomination and may-qualify are never quick wins", () => {
  assert.equal(isQuickWin({
    apply_type: "direct_form",
    eligibilityRules: { requires_nomination: true },
  }), false);
  assert.equal(isQuickWin({
    apply_type: "direct_form",
    labels: ["Needs campus nomination"],
  }), false);
  assert.equal(isQuickWin({ apply_type: "direct_form", mayQualify: true }), false);
});

test("essay mention demotes, never promotes", () => {
  assert.equal(isQuickWin({
    apply_type: "direct_form",
    description: "Submit a 500-word essay with your application.",
  }), false);
  assert.equal(isQuickWin({
    apply_type: "account_required",
    description: "No writing sample needed.",
  }), false);
  assert.equal(isQuickWin({
    apply_type: "direct_form",
    description: "For STEM majors at AUC schools.",
  }), true);
});

test("quick sort: effort asc, then match desc, then amount desc", () => {
  const rows = [
    { id: "unknown", apply_type: null, matchPercentage: 100, award_amount: 9000 },
    { id: "direct-low", apply_type: "direct_form", matchPercentage: 70, award_amount: 500 },
    { id: "direct-high", apply_type: "direct_form", matchPercentage: 90, award_amount: 100 },
    { id: "account", apply_type: "account_required", matchPercentage: 100, award_amount: 9000 },
  ];
  assert.deepEqual(
    sortMatches(rows, "quick").map((r) => r.id),
    ["direct-high", "direct-low", "unknown", "account"],
  );
});

test("deadline sort puts null deadlines last; fit keeps current order", () => {
  const rows = [
    { id: "none", deadline: null, matchPercentage: 100, award_amount: 1 },
    { id: "later", deadline: "2027-06-01", matchPercentage: 70, award_amount: 1 },
    { id: "sooner", deadline: "2027-02-01", matchPercentage: 70, award_amount: 1 },
  ];
  assert.deepEqual(
    sortMatches(rows, "deadline").map((r) => r.id),
    ["sooner", "later", "none"],
  );
  assert.deepEqual(
    sortMatches(rows, "fit").map((r) => r.id),
    ["none", "sooner", "later"],
  );
});

test("strip selection caps at 3, soonest first, empty stays empty", () => {
  const quick = (id: string, deadline: string | null, award_amount = 100) => ({
    id, apply_type: "direct_form", deadline, award_amount,
  });
  const rows = [
    quick("d", "2027-05-01"),
    quick("a", "2027-01-01"),
    quick("c", "2027-03-01"),
    quick("b", "2027-02-01"),
    { id: "may", apply_type: "direct_form", deadline: "2026-12-01", award_amount: 9999, mayQualify: true },
    { id: "unknown", apply_type: null, deadline: "2026-12-01", award_amount: 9999 },
  ];
  assert.deepEqual(selectQuickWins(rows).map((r) => r.id), ["a", "b", "c"]);
  assert.deepEqual(selectQuickWins([]), []);
  assert.deepEqual(selectQuickWins([{ apply_type: null }]), []);
});

test("non-canonical apply_type values are standard, never quick", () => {
  for (const v of ["", " ", "Direct_Form", " direct_form ", "direct", "form"]) {
    assert.equal(effortTier({ apply_type: v }), "standard", v);
    assert.equal(isQuickWin({ apply_type: v }), false, v);
  }
});
test("all-unknown catalog yields no strip", () => {
  assert.deepEqual(selectQuickWins([
    { apply_type: null }, { apply_type: "account_required" }, {},
  ]), []);
});
