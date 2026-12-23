import test from "node:test";
import assert from "node:assert/strict";
import { aggregatePilotNumbers, pilotNumbersCsv } from "../src/lib/pilotNumbers.ts";

const now = new Date("2027-01-15T12:00:00Z");
const profiles = [
  { user_id: "pro1", school: "morehouse" },
  { user_id: "free1", school: "morehouse" },
  { user_id: "free2", school: "spelman" },
  { user_id: "expired", school: "spelman" },
];
const entitlements = [
  { user_id: "pro1", expires_at: null },
  { user_id: "expired", expires_at: "2026-12-31T00:00:00Z" },
];
const applications = [
  { user_id: "pro1", award_amount: 5000 },
  { user_id: "pro1", award_amount: 1000 },
  { user_id: "free1", award_amount: 2000 },
];
const outcomes = [
  { user_id: "pro1", outcome: "won" as const, award_amount_snapshot: "4500" },
  { user_id: "free1", outcome: "lost" as const, award_amount_snapshot: null },
  { user_id: "free2", outcome: "waitlisted" as const, award_amount_snapshot: null },
];
const matchCounts = new Map([["pro1", 3], ["free1", 0], ["free2", 2]]);

const numbers = aggregatePilotNumbers({ profiles, applications, outcomes, entitlements, matchCounts, now });

test("all-students totals: applied and reported-won dollars", () => {
  assert.deepEqual(numbers.all, {
    students: 4, matches: 5, studentsWithMatch: 2,
    markedApplied: 3, studentsApplied: 2, dollarsApplied: 8000,
    outcomesReported: 3, won: 1, dollarsWon: 4500,
  });
});

test("pro vs free split; expired entitlement counts as free", () => {
  assert.equal(numbers.pro.students, 1);
  assert.equal(numbers.pro.dollarsApplied, 6000);
  assert.equal(numbers.pro.dollarsWon, 4500);
  assert.equal(numbers.free.students, 3);
  assert.equal(numbers.free.markedApplied, 1);
  assert.equal(numbers.free.dollarsWon, 0);
  assert.equal(numbers.free.outcomesReported, 2);
});

test("by-school cohorts, largest first", () => {
  assert.deepEqual(numbers.bySchool.map(s => s.school), ["morehouse", "spelman"]);
  assert.equal(numbers.bySchool[0].totals.dollarsWon, 4500);
  assert.equal(numbers.bySchool[1].totals.students, 2);
  assert.equal(numbers.bySchool[1].totals.matches, 2);
});

test("csv carries cohorts and reported-won labeling", () => {
  const csv = pilotNumbersCsv(numbers);
  const lines = csv.trim().split("\n");
  assert.match(lines[0], /dollars_won_reported/);
  assert.equal(lines[1], "all_students,4,5,2,3,2,8000,3,1,4500");
  assert.equal(lines[2], "pro,1,3,1,2,1,6000,1,1,4500");
  assert.ok(lines.some(l => l.startsWith("school_spelman,")));
});

test("empty pilot aggregates to zeros, not NaN", () => {
  const empty = aggregatePilotNumbers({
    profiles: [], applications: [], outcomes: [], entitlements: [], matchCounts: new Map(), now,
  });
  assert.equal(empty.all.dollarsWon, 0);
  assert.deepEqual(empty.bySchool, []);
});
