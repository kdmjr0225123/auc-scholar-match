// Run: npm test
// Pipeline hygiene: dedupe identity, synthetic coverage, quality verdicts.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeScholarshipKey,
  isDuplicateScholarship,
  testCoverage,
  qualityVerdict,
  deadlinePassed,
} from "../supabase/functions/_shared/pipeline-gates.ts";

test("dedupe key ignores case and extra whitespace", () => {
  assert.equal(
    normalizeScholarshipKey("  UNCF  STEM Scholars ", "UNCF"),
    normalizeScholarshipKey("uncf stem scholars", " uncf "),
  );
  assert.ok(isDuplicateScholarship(
    { name: "UNCF STEM Scholars", provider: "UNCF" },
    [{ name: "uncf stem scholars", provider: "UNCF" }],
  ));
  assert.ok(!isDuplicateScholarship(
    { name: "UNCF STEM Scholars", provider: "UNCF" },
    [{ name: "UNCF STEM Scholars", provider: "TMCF" }],
  ));
  assert.ok(!isDuplicateScholarship({ name: null, provider: null }, [{ name: null, provider: null }]));
});

test("niche award passes coverage without a matching current student", () => {
  const testers = [{ school: "morehouse", major: "Computer Science", gpa: 3.5 }];
  const synthetic = [{ school: "spelman", major: "Biology", gpa: 3.8 }];
  // Rare major + high GPA floor at one AUC school: no tester/canary matches,
  // but a plausible AUC undergrad could.
  assert.ok(testCoverage(["morris_brown"], ["Music"], 3.9, testers, synthetic).pass);
  assert.match(testCoverage([], [], null, testers, synthetic).reason, /enrolled/);
  assert.match(testCoverage(["spelman"], ["Biology"], 3.5, testers, synthetic).reason, /synthetic coverage profile/);
});

test("impossible restrictions still fail coverage", () => {
  assert.ok(!testCoverage(["harvard"], [], null, [], []).pass);
  assert.ok(!testCoverage([], [], 4.5, [], []).pass);
});

test("quality verdict: soft failures never quarantine, hard failures do", () => {
  assert.equal(qualityVerdict([]), "pass");
  assert.equal(qualityVerdict([{ reason: "Missing deadline", hard: false }]), "keep");
  assert.equal(qualityVerdict([{ reason: "CAPTCHA marker", hard: false }, { reason: "timeout", hard: false }]), "keep");
  assert.equal(qualityVerdict([{ reason: "Missing deadline", hard: false }, { reason: "URL returns 404", hard: true }]), "quarantine");
});

test("deadlinePassed: null/invalid never counts, date-only is live through its day", () => {
  const now = new Date("2026-12-23T12:00:00Z");
  assert.equal(deadlinePassed(null, now), false);
  assert.equal(deadlinePassed("not-a-date", now), false);
  assert.equal(deadlinePassed("2025-09-01", now), true);
  assert.equal(deadlinePassed("2026-12-23", now), false);
  assert.equal(deadlinePassed("2026-03-15", now), true);
});
