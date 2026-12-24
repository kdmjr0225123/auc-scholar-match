import test from "node:test";
import assert from "node:assert/strict";
import {
  GPA_BANDS,
  PREVIEW_SCHOOLS,
  isGpaBand,
  isPreviewSchool,
  parseMatchPreview,
} from "../src/lib/matchPreview.ts";

test("preview vocabulary is exactly the four AUC schools", () => {
  assert.deepEqual(
    PREVIEW_SCHOOLS.map((s) => s.value),
    ["morehouse", "spelman", "clark_atlanta", "morris_brown"],
  );
  assert.equal(isPreviewSchool("morehouse"), true);
  assert.equal(isPreviewSchool("howard"), false);
});

test("GPA bands use conservative lower bounds", () => {
  assert.deepEqual(
    GPA_BANDS.map((b) => [b.value, b.lowerBound]),
    [
      ["under_2_5", 0],
      ["2_5_to_2_99", 2.5],
      ["3_0_to_3_49", 3.0],
      ["3_5_plus", 3.5],
    ],
  );
  assert.equal(isGpaBand("3_0_to_3_49"), true);
  assert.equal(isGpaBand("3.2"), false);
});

test("parseMatchPreview accepts a well-formed RPC payload", () => {
  const r = parseMatchPreview({
    match_count: 12,
    total_amount: 84500,
    may_qualify_count: 3,
    examples: [
      { name: "A Award", award_amount: 45000, deadline: "2027-04-01" },
      { name: "B Award", award_amount: 10000, deadline: null },
    ],
  });
  assert.deepEqual(r, {
    matchCount: 12,
    totalAmount: 84500,
    mayQualifyCount: 3,
    examples: [
      { name: "A Award", award_amount: 45000, deadline: "2027-04-01" },
      { name: "B Award", award_amount: 10000, deadline: null },
    ],
  });
});

test("parseMatchPreview caps examples at three and drops malformed rows", () => {
  const r = parseMatchPreview({
    match_count: 9,
    total_amount: 1000,
    examples: [
      { name: "", award_amount: 5, deadline: null },
      { name: "One", award_amount: 400, deadline: null },
      { name: "Two", award_amount: 300, deadline: null },
      { name: "Three", award_amount: 200, deadline: null },
      { name: "Four", award_amount: 100, deadline: null },
    ],
  });
  assert.equal(r?.examples.length, 3);
  assert.equal(r?.mayQualifyCount, 0);
});

test("parseMatchPreview reads example amounts from award_amount, not amount", () => {
  const r = parseMatchPreview({
    match_count: 2,
    total_amount: 5000,
    may_qualify_count: 0,
    examples: [
      { name: "Current Shape", award_amount: 5000, deadline: "2027-01-15" },
      { name: "Old Shape", amount: 9999, deadline: null },
    ],
  });
  assert.deepEqual(r?.examples, [
    { name: "Current Shape", award_amount: 5000, deadline: "2027-01-15" },
  ]);
});

test("parseMatchPreview rejects malformed payloads", () => {
  assert.equal(parseMatchPreview(null), null);
  assert.equal(parseMatchPreview("nope"), null);
  assert.equal(parseMatchPreview({ match_count: -1, total_amount: 5 }), null);
  assert.equal(parseMatchPreview({ total_amount: 5 }), null);
});
