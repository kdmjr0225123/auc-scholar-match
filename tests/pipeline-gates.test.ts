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
  isInconclusiveStatus,
  failedLinkStatus,
  takeWithinBudget,
  byAuditPriority,
  holdExpired,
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

test("bot blocks and outages are inconclusive, missing pages are not", () => {
  for (const s of [401, 403, 408, 429, 500, 503]) assert.ok(isInconclusiveStatus(s), String(s));
  for (const s of [400, 404, 410]) assert.ok(!isInconclusiveStatus(s), String(s));
});

test("takedown link_status is always a value the database accepts", () => {
  // scholarships_link_status_check. "security_flagged" is not in it, which
  // silently kept malware and dead-link rows live until 2026-12-27.
  const allowed = ["unchecked", "ok", "broken", "redirected", "captcha", "timeout", "aggregator"];
  const ok = { pass: true, reason: "ok" };
  const skipped = { pass: false, reason: "Skipped -- no valid URL to test" };
  const malware = failedLinkStatus({ url_resolves: ok, no_malware: { pass: false, reason: "SECURITY: ClickFix" } });
  const dead = failedLinkStatus({ url_resolves: { pass: false, reason: "URL returns HTTP 404" }, no_malware: skipped });
  const expired = failedLinkStatus({ url_resolves: ok, no_malware: ok });
  assert.deepEqual([malware, dead, expired], ["broken", "broken", "ok"]);
  for (const v of [malware, dead, expired]) assert.ok(allowed.includes(v));
});

test("audit stops starting batches when time runs out and keeps finished results", async () => {
  let batches = 0;
  const done = await takeWithinBudget([1, 2, 3, 4, 5, 6], 2, () => batches++ < 2, async (n) => n * 10);
  assert.deepEqual(done, [10, 20, 30, 40]);
});

test("audit order: past deadline, never checked, then oldest check", () => {
  const now = new Date("2026-12-27T12:00:00Z");
  const rows = [
    { id: "recent", deadline: "2027-02-01", link_checked_at: "2026-12-26T00:00:00Z" },
    { id: "old", deadline: "2027-02-01", link_checked_at: "2026-12-20T00:00:00Z" },
    { id: "never", deadline: null, link_checked_at: null },
    { id: "expired", deadline: "2026-12-20", link_checked_at: "2026-12-26T00:00:00Z" },
  ];
  assert.deepEqual(rows.sort(byAuditPriority("link_checked_at", now)).map((r) => r.id), ["expired", "never", "old", "recent"]);
});

test("held rows expire by completed audits, so an outage does not age them", () => {
  const audits = Array.from({ length: 14 }, (_, i) => `2026-12-${String(i + 2).padStart(2, "0")}T11:30:00Z`);
  assert.ok(holdExpired("2026-12-01T10:50:00Z", audits, 14));
  assert.ok(!holdExpired("2026-12-01T10:50:00Z", audits.slice(5), 14)); // 5 days down
  assert.ok(!holdExpired("2026-12-10T10:50:00Z", audits, 14));
  assert.ok(!holdExpired(null, audits, 14));
});
