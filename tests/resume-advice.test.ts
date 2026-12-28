import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  detectResumeFacts,
  inventsFacts,
  isStaleAdvice,
  reconcileAdviceText,
  reconcileEdits,
  removeInventedFacts,
} from "../src/lib/resumeAdvice.ts";

const FULL_RESUME = [
  "Jordan Lee",
  "jordan.lee@morehouse.edu | (404) 555-0132 | github.com/jordanlee | linkedin.com/in/jordanlee",
  "EDUCATION",
  "Morehouse College, B.S. Computer Science — GPA: 3.6/4.0",
  "EXPERIENCE",
  "Software intern, built dashboards for 200 users",
  "PROJECTS",
  "Scholarship tracker app",
  "SKILLS",
  "TypeScript, Python, GitHub",
].join("\n");

const SPARSE_RESUME = [
  "Jordan Lee",
  "EDUCATION",
  "Morehouse College, B.S. Computer Science",
  "SKILLS",
  "TypeScript, Python, GitHub",
].join("\n");

test("detectResumeFacts finds GPA, links, contact, and sections", () => {
  const facts = detectResumeFacts(FULL_RESUME);
  assert.equal(facts.has_gpa, true);
  assert.equal(facts.has_github_link, true);
  assert.equal(facts.has_linkedin_link, true);
  assert.equal(facts.has_contact_info, true);
  assert.deepEqual(facts.sections_found.sort(), ["education", "experience", "projects", "skills"]);
});

test("the word GitHub in a skills list is not a GitHub link", () => {
  const facts = detectResumeFacts(SPARSE_RESUME);
  assert.equal(facts.has_github_link, false);
  assert.equal(facts.has_gpa, false);
  assert.equal(facts.has_contact_info, false);
});

test("demo regression: 'Add GPA' / 'Include a GitHub link' are stale when both are present", () => {
  const facts = detectResumeFacts(FULL_RESUME);
  assert.equal(isStaleAdvice("Add GPA to your education section.", facts), true);
  assert.equal(isStaleAdvice("Include a GitHub link so recruiters can see your code.", facts), true);
  assert.equal(isStaleAdvice("Your LinkedIn is missing from the header.", facts), true);
  assert.equal(isStaleAdvice("No contact info is listed.", facts), true);
  assert.equal(isStaleAdvice("Add a projects section to show your work.", facts), true);
});

test("the same advice is kept when the thing is actually absent", () => {
  const facts = detectResumeFacts(SPARSE_RESUME);
  assert.equal(isStaleAdvice("Add your GPA to the education section.", facts), false);
  assert.equal(isStaleAdvice("Include a GitHub link so recruiters can see your code.", facts), false);
  assert.equal(isStaleAdvice("Add contact info so recruiters can reach you.", facts), false);
  assert.equal(isStaleAdvice("Add an experience section.", facts), false);
});

test("placement and quality coaching about present items is kept", () => {
  const facts = detectResumeFacts(FULL_RESUME);
  assert.equal(isStaleAdvice("Move your GPA higher so it stands out.", facts), false);
  assert.equal(isStaleAdvice("Your GitHub link is buried — make it more prominent.", facts), false);
  assert.equal(isStaleAdvice("Add quantified results to your experience section bullets.", facts), false);
  assert.equal(isStaleAdvice("Add metrics to your projects section entries.", facts), false);
});

test("reconcileEdits drops stale notes and duplicate add-edits, keeps the rest", () => {
  const facts = detectResumeFacts(FULL_RESUME);
  const edits = [
    { type: "note", comment: "Add GPA under Education.", replacement: "" },
    { type: "add", comment: "Surface this in the header.", replacement: "github.com/jordanlee" },
    { type: "rewrite", comment: "Quantify this bullet's impact.", replacement: "Built dashboards for 200 users, cutting report time 40%." },
    { type: "note", comment: "Strong GPA — keep it visible.", replacement: "" },
  ];
  const kept = reconcileEdits(edits, facts);
  assert.deepEqual(kept.map((e) => e.comment), [
    "Quantify this bullet's impact.",
    "Strong GPA — keep it visible.",
  ]);
});

test("reconcileAdviceText drops only the stale sentence", () => {
  const facts = detectResumeFacts(FULL_RESUME);
  const text = "Solid technical resume. Add your GPA so schools can see it. Quantify two more bullets.";
  assert.equal(
    reconcileAdviceText(text, facts),
    "Solid technical resume. Quantify two more bullets.",
  );
});

const KNOWN = [
  "● Designed and shipped a lifecycle-state management API for cloud infrastructure",
  "● Selected as one of 20 interns at the MIT Media Lab, working in Python and AI-driven analysis",
  "● Managed a $1,200 budget for six events",
].join("\n");

test("live regression: made-up results, links and tools are invented facts", () => {
  for (const suggestion of [
    "● Designed and shipped a lifecycle‑state management API, cutting deployment time by 15%.",
    "● Partnered with sponsors, attracting 120 participants",
    "● Built datasets for a policy brief adopted by two local health groups.",
    "● Built Python tools, boosting productivity by 20%",
    " | github.com/jordanlee",
    "Technologies: React, Node.js, Google Maps API",
    ", Git, Docker, AWS",
  ]) assert.equal(inventsFacts(suggestion, KNOWN), true, suggestion);
});

test("rewording what is on the page, or asking in brackets, is fine", () => {
  for (const suggestion of [
    "● Shipped a lifecycle‑state management API for cloud infrastructure, [what got faster, and by how much?]",
    "● Selected as 1 of 20 MIT Media Lab interns; used Python for AI‑driven analysis",
    "● Managed a $1200 budget across 6 events",
    " | GitHub: [your profile link]",
    "",
  ]) assert.equal(inventsFacts(suggestion, KNOWN), false, suggestion);
});

test("an edit that invents a fact becomes a note that keeps the comment", () => {
  const [bad, good] = removeInventedFacts([
    { type: "rewrite", comment: "Show the result", replacement: "Cut costs by 40%" },
    { type: "rewrite", comment: "Tighten", replacement: "Managed a $1,200 budget" },
  ], KNOWN);
  assert.deepEqual(bad, { type: "note", comment: "Show the result", replacement: "" });
  assert.equal(good.replacement, "Managed a $1,200 budget");
});

test("the app and edge function copies are identical", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.equal(read("../src/lib/resumeAdvice.ts"), read("../supabase/functions/_shared/resume-advice.ts"));
});
