import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  heroProof,
  statHeroValue,
  statHeroLabel,
  activeListingsValue,
  activeListingsLabel,
  shouldShowExamples,
} from "../src/lib/headlineStats.ts";

const stats = { totalPerYear: 335303, classifiedCount: 59, activeCount: 68 };

test("dollar total always pairs with classified count, never active", () => {
  assert.match(heroProof(stats), /\$335,303/);
  assert.match(heroProof(stats), /across 59 scholarships and paid summer programs/);
  assert.doesNotMatch(heroProof(stats), /68/);
  assert.match(statHeroLabel(stats), /59 amount-verified/);
  assert.doesNotMatch(statHeroLabel(stats), /68/);
});

test("active count is labeled distinctly from the verified total", () => {
  assert.equal(activeListingsValue(stats), "68");
  assert.equal(activeListingsLabel(stats), "Active listings · 59 amount-verified");
});

test("loading state yields null (skeleton), never a dash placeholder", () => {
  assert.equal(statHeroValue(null), null);
  assert.equal(activeListingsValue(null), null);
  assert.doesNotMatch(heroProof(null), /—|\$/);
});

test("examples show on school pages too — not gated on generic landing", () => {
  assert.equal(shouldShowExamples(2), true);
  assert.equal(shouldShowExamples(0), false);
  const landing = readFileSync(new URL("../src/pages/Landing.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(landing, /!schoolPage && preview/);
  assert.match(landing, /shouldShowExamples\(preview\.length\)/);
});

test("landing stats never render a dash placeholder", () => {
  const landing = readFileSync(new URL("../src/pages/Landing.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(landing, /:\s*'—'/);
  assert.match(landing, /ev-stat-skeleton/);
});

test("school tiles link to their school pages with link cue", () => {
  const landing = readFileSync(new URL("../src/pages/Landing.tsx", import.meta.url), "utf8");
  assert.match(landing, /href=\{page \? `\/\$\{page\.slug\}`/);
  assert.match(landing, /ev-spine-cue">See matches/);
  assert.match(landing, /aria-label=\{page \? `Elevaid for/);
});
