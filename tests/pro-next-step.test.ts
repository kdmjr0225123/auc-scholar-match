import { test } from "node:test";
import assert from "node:assert/strict";
import { nextStepFor } from "../src/lib/proNextStep.ts";

const base = { applied: false, review: null, hasEssay: false, latestCritique: null };

test("starts with the resume check", () => {
  assert.equal(nextStepFor(base).action, "resume");
});

test("high-impact issues hold the student on the resume until one re-check", () => {
  const first = nextStepFor({ ...base, review: { highImpactFlags: 2, rechecked: false } });
  assert.equal(first.action, "resume");
  assert.match(first.text, /2 high-impact resume issues/);
  assert.equal(nextStepFor({ ...base, review: { highImpactFlags: 2, rechecked: true } }).action, "essay");
});

test("lower-impact flags never block the essay", () => {
  assert.equal(nextStepFor({ ...base, review: { highImpactFlags: 0, rechecked: false } }).action, "essay");
});

test("essay steps go draft, then revise", () => {
  const review = { highImpactFlags: 0, rechecked: true };
  assert.match(nextStepFor({ ...base, review, hasEssay: true }).text, /draft/);
  assert.match(nextStepFor({ ...base, review, hasEssay: true, latestCritique: 66 }).text, /66/);
});

test("applied wins over everything", () => {
  assert.equal(nextStepFor({ ...base, applied: true, latestCritique: 90 }).action, "none");
});
