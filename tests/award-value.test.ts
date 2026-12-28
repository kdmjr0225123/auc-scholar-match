// Run: npm test
// Award-value normalization mirrors award_per_year_value() in the
// credibility migration: classified student awards only, per-year value
// at the conservative range floor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { awardAmountText, awardPerYearValue, awardPeriodLabel } from "../src/lib/awardValue.ts";

test("per_year and one_time count once, at amount_min floor when present", () => {
  assert.equal(awardPerYearValue({ award_amount: 10000, award_period: "per_year", recipient_type: "student" }), 10000);
  assert.equal(awardPerYearValue({ award_amount: 10000, amount_min: 5000, amount_max: 10000, award_period: "per_year", recipient_type: "student" }), 5000);
  assert.equal(awardPerYearValue({ award_amount: 2500, award_period: "one_time", recipient_type: "both" }), 2500);
});

test("per_semester doubles, total_degree spreads over renewable years (default 4)", () => {
  assert.equal(awardPerYearValue({ award_amount: 3000, award_period: "per_semester", recipient_type: "student" }), 6000);
  assert.equal(awardPerYearValue({ award_amount: 40000, award_period: "total_degree", renewable_years: 4, recipient_type: "student" }), 10000);
  assert.equal(awardPerYearValue({ award_amount: 40000, award_period: "total_degree", recipient_type: "student" }), 10000);
  assert.equal(awardPerYearValue({ award_amount: 30000, award_period: "total_degree", renewable_years: 3, recipient_type: "student" }), 10000);
});

test("unclassified and institutional awards never count", () => {
  assert.equal(awardPerYearValue({ award_amount: 100000, award_period: "unknown", recipient_type: "student" }), null);
  assert.equal(awardPerYearValue({ award_amount: 100000, award_period: "per_year", recipient_type: "institutional" }), null);
  assert.equal(awardPerYearValue({ award_amount: 100000, award_period: "per_year", recipient_type: "unknown" }), null);
  assert.equal(awardPerYearValue({ award_amount: 100000 }), null);
  assert.equal(awardPerYearValue({ award_period: "per_year", recipient_type: "student" }), null);
});

test("period labels", () => {
  assert.equal(awardPeriodLabel({ award_period: "per_year" }), "/yr");
  assert.equal(awardPeriodLabel({ award_period: "per_semester" }), "/semester");
  assert.equal(awardPeriodLabel({ award_period: "one_time" }), " one-time");
  assert.equal(awardPeriodLabel({ award_period: "total_degree" }), " total");
  assert.equal(awardPeriodLabel({ award_period: "unknown" }), "");
  assert.equal(awardPeriodLabel({}), "");
});

test("amounts that vary say so; fixed amounts don't", () => {
  assert.equal(awardAmountText({ award_amount: 20000, amount_min: 2500, amount_max: 20000, award_period: "one_time" }), "Up to $20,000");
  assert.equal(awardAmountText({ award_amount: 5000, amount_min: null, amount_max: 5000, award_period: "per_year" }), "Up to $5,000");
  assert.equal(awardAmountText({ award_amount: 6500, amount_min: 6500, amount_max: 6500, award_period: "one_time" }), "$6,500");
  // Not classified yet: we don't know that it varies, so show the plain figure.
  assert.equal(awardAmountText({ award_amount: 7000, amount_max: 7000, award_period: "unknown" }), "$7,000");
  assert.equal(awardAmountText({}), "Amount varies");
});
