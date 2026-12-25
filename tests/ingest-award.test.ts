import test from "node:test";
import assert from "node:assert/strict";
import { classifyAward, stagedAmountHint } from "../supabase/functions/_shared/ingest-award.ts";

const base = {
  period: "per_year",
  amount_min: 10000,
  amount_max: 10000,
  renewable: false,
  renewable_years: null,
  recipient_type: "student",
  service_obligation: false,
  service_obligation_note: null,
  amount_evidence: "$10,000 per year",
  confidence: "high",
};
const with_ = (patch: Record<string, unknown>) => ({ ...base, ...patch });

test("base fixture classifies exactly", () => {
  const c = classifyAward(base, "$10,000");
  assert.deepEqual(c.holdReasons, []);
  assert.equal(c.rejectReason, null);
  assert.equal(c.columns?.award_period, "per_year");
  assert.equal(c.columns?.amount_min, 10000);
  assert.equal(c.columns?.amount_max, 10000);
  assert.equal(c.columns?.recipient_type, "student");
  assert.match(c.summary, /\$10,000 per year/);
});

test("missing / non-object award holds", () => {
  for (const raw of [undefined, null, "open", [base]]) {
    const c = classifyAward(raw, "$10,000");
    assert.equal(c.columns, null);
    assert.ok(c.holdReasons.length > 0);
  }
});

test("low/missing/garbage confidence holds; medium passes", () => {
  for (const confidence of ["low", undefined, "banana"]) {
    assert.ok(classifyAward(with_({ confidence })).holdReasons.length > 0, String(confidence));
  }
  assert.deepEqual(classifyAward(with_({ confidence: "medium" })).holdReasons, []);
});

test("period synonyms map; unknown periods hold", () => {
  assert.equal(classifyAward(with_({ period: "annually" })).columns?.award_period, "per_year");
  assert.equal(classifyAward(with_({ period: "per term" })).columns?.award_period, "per_semester");
  assert.equal(classifyAward(with_({ period: "lump sum" })).columns?.award_period, "one_time");
  assert.equal(classifyAward(with_({ period: "total" })).columns?.award_period, "total_degree");
  for (const period of [null, "unknown", "weekly"]) {
    assert.ok(classifyAward(with_({ period })).holdReasons.length > 0, String(period));
  }
});

test("range, up-to, at-least amounts", () => {
  const range = classifyAward(with_({ amount_min: 1000, amount_max: 5000 }), "$1,000–$5,000");
  assert.deepEqual(range.holdReasons, []);
  assert.equal(range.columns?.amount_min, 1000);
  const upTo = classifyAward(with_({ amount_min: null, amount_max: 5000 }));
  assert.deepEqual(upTo.holdReasons, []);
  assert.equal(upTo.columns?.amount_min, null);
  const atLeast = classifyAward(with_({ amount_min: 5000, amount_max: null }));
  assert.deepEqual(atLeast.holdReasons, []);
  assert.equal(atLeast.columns?.amount_max, null);
});

test("no dollar amount holds; inverted range holds", () => {
  assert.ok(classifyAward(with_({ amount_min: null, amount_max: null })).holdReasons.length > 0);
  assert.ok(classifyAward(with_({ amount_min: 5000, amount_max: 1000 })).holdReasons.length > 0);
});

test("amount coercion: strict strings ok, junk holds", () => {
  assert.deepEqual(classifyAward(with_({ amount_min: "$5,000", amount_max: "5000.50" })).holdReasons, []);
  for (const v of ["5k", "$5,000/yr", 0, -5, 600000, NaN]) {
    assert.ok(classifyAward(with_({ amount_min: v, amount_max: v })).holdReasons.length > 0, String(v));
  }
});

test("staged cross-check: >20% disagreement holds, no hint passes, within 20% passes", () => {
  assert.ok(classifyAward(base, "$40,000 total").holdReasons.length > 0);
  assert.deepEqual(classifyAward(base, null).holdReasons, []);
  assert.deepEqual(classifyAward(base, "varies").holdReasons, []);
  assert.deepEqual(classifyAward(base, "$9,000").holdReasons, []);
});

test("renewable rules", () => {
  assert.deepEqual(classifyAward(with_({ renewable: "yes", renewable_years: 4 })).holdReasons, []);
  for (const y of [0, 9, 2.5, "four"]) {
    assert.ok(classifyAward(with_({ renewable: true, renewable_years: y })).holdReasons.length > 0, String(y));
  }
  assert.ok(classifyAward(with_({ renewable: false, renewable_years: 4 })).holdReasons.length > 0);
  assert.ok(classifyAward(with_({ period: "one_time", renewable: true })).holdReasons.length > 0);
});

test("recipient mapping; institutional reject at high, hold at medium; unknown holds", () => {
  assert.equal(classifyAward(with_({ recipient_type: "individual" })).columns?.recipient_type, "student");
  const inst = classifyAward(with_({ recipient_type: "school" }));
  assert.ok(inst.rejectReason);
  assert.deepEqual(inst.holdReasons, []);
  assert.equal(inst.columns, null);
  const instMed = classifyAward(with_({ recipient_type: "institutional", confidence: "medium" }));
  assert.equal(instMed.rejectReason, null);
  assert.ok(instMed.holdReasons.length > 0);
  for (const recipient_type of [null, "unknown"]) {
    assert.ok(classifyAward(with_({ recipient_type })).holdReasons.length > 0);
  }
});

test("service obligation rules", () => {
  const ok = classifyAward(with_({ service_obligation: true, service_obligation_note: "4 years active-duty service" }));
  assert.deepEqual(ok.holdReasons, []);
  assert.equal(ok.columns?.service_obligation_note, "4 years active-duty service");
  assert.ok(classifyAward(with_({ service_obligation: true, service_obligation_note: null })).holdReasons.length > 0);
  assert.ok(classifyAward(with_({ service_obligation: undefined })).holdReasons.length > 0);
  assert.ok(classifyAward(with_({ service_obligation: "maybe" })).holdReasons.length > 0);
  const stray = classifyAward(with_({ service_obligation: false, service_obligation_note: "stray" }));
  assert.deepEqual(stray.holdReasons, []);
  assert.equal(stray.columns?.service_obligation_note, null);
});

test("stagedAmountHint", () => {
  assert.equal(stagedAmountHint("$1,000–$5,000"), 5000);
  assert.equal(stagedAmountHint("10000"), 10000);
  assert.equal(stagedAmountHint(7500), 7500);
  assert.equal(stagedAmountHint("full tuition"), null);
  assert.equal(stagedAmountHint(null), null);
});

test("long evidence quote truncates in summary, still passes", () => {
  const c = classifyAward(with_({ amount_evidence: "x".repeat(500) }));
  assert.deepEqual(c.holdReasons, []);
  assert.ok(c.summary.length < 400);
});
