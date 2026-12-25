import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SCHOOL_PAGES, schoolPageBySlug } from "../src/lib/schoolPages.ts";
import { PREVIEW_SCHOOLS } from "../src/lib/matchPreview.ts";

test("exactly four school pages with unique slugs and schools", () => {
  assert.equal(SCHOOL_PAGES.length, 4);
  assert.equal(new Set(SCHOOL_PAGES.map((p) => p.slug)).size, 4);
  assert.equal(new Set(SCHOOL_PAGES.map((p) => p.school)).size, 4);
  const valid = new Set<string>(PREVIEW_SCHOOLS.map((s) => s.value));
  for (const p of SCHOOL_PAGES) assert.ok(valid.has(p.school), p.school);
});

test("slug maps to the RPC school value, hyphens to underscores", () => {
  assert.equal(schoolPageBySlug("morehouse")?.school, "morehouse");
  assert.equal(schoolPageBySlug("spelman")?.school, "spelman");
  assert.equal(schoolPageBySlug("clark-atlanta")?.school, "clark_atlanta");
  assert.equal(schoolPageBySlug("morris-brown")?.school, "morris_brown");
  assert.equal(schoolPageBySlug("howard"), null);
  assert.equal(schoolPageBySlug(undefined), null);
});

test("no copy field invents per-school stats", () => {
  for (const p of SCHOOL_PAGES) {
    for (const field of [p.kicker, p.heroSub, p.foundingLine, p.title, p.description]) {
      assert.doesNotMatch(field, /\$\d|\d+\s+(scholarships|students)/i, field);
    }
  }
});

test("unfurl shells match schoolPages copy and canonical", () => {
  for (const p of SCHOOL_PAGES) {
    const html = readFileSync(new URL(`../public/${p.slug}.html`, import.meta.url), "utf8");
    assert.ok(html.includes(`<title>${p.title}</title>`), p.slug);
    assert.ok(html.includes(`content="${p.description}"`), p.slug);
    assert.ok(html.includes(`rel="canonical" href="https://elevaid.app/${p.slug}"`), p.slug);
    assert.ok(html.includes(`property="og:url" content="https://elevaid.app/${p.slug}"`), p.slug);
    assert.doesNotMatch(html, /\$\d|\d+\s+(scholarships|students)/i, p.slug);
    assert.doesNotMatch(html, /elevaid\.pro/, p.slug);
  }
});
