import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { qualityVerdict, deadlinePassed, type QualityFailure } from "../_shared/pipeline-gates.ts";
import { isPipelineCaller } from "../_shared/pipeline-auth.ts";

// Pipeline hygiene (2026-12-23): this legacy checker aligns with
// scholarship-audit's philosophy — live rows are NEVER hard-deleted.
// Hard failures (dead URL, past deadline, aggregator, ineligible schools,
// not-open description) soft-deactivate to quarantined. Soft failures
// (missing/invalid deadline, bare CAPTCHA markers, network timeouts) are
// logged and the row keeps its current state: a rolling-deadline award or
// a reCAPTCHA on an application form is not grounds to remove a listing.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// The 4 niched schools this platform serves. The "school" enum in the DB
// only contains these 4 values, so any populated eligible_schools array
// already satisfies the "applicable to our schools" gate by construction.
// An EMPTY eligible_schools array means "open to everyone" (which trivially
// includes these 4), so that also passes. What we actually need to guard
// against is a scholarship having NO eligibility_rules row at all, which
// silently makes it unmatchable on the dashboard regardless of how it scores.
const HBCU_SCHOOLS = ["morehouse", "spelman", "clark_atlanta", "morris_brown"];

const FETCH_TIMEOUT_MS = 9000;
const MIN_DESCRIPTION_LENGTH = 40;

// Third-party scholarship discovery/listing sites. A link to one of these
// is, by definition, not a direct link to the sponsor's own application —
// it's a database page that talks ABOUT the scholarship, often with a
// generic /scholarships/ browse URL rather than anything specific. This
// list is a starting set based on known offenders, not exhaustive.
const AGGREGATOR_DOMAINS = [
  "scholarships360.org",
  "scholarships.com",
  "niche.com",
  "unigo.com",
  "cappex.com",
  "fastweb.com",
  "scholarshipowl.com",
  "studentscholarships.org",
];

// Phrases that indicate a scholarship isn't actually open for applications
// right now, even if its deadline field is comfortably in the future —
// e.g. a description that says the next cycle hasn't started yet.
const NOT_CURRENTLY_OPEN_PHRASES = [
  "next cycle opens",
  "applications open in",
  "applications will open",
  "opening soon",
  "coming soon",
  "check back",
  "currently closed",
  "applications are closed",
  "no longer accepting applications",
  "not currently accepting",
];

// Challenge pages that block the content. A reCAPTCHA on an application
// form is normal and is NOT a wall, so bare "captcha" only counts when the
// page has almost no readable content (mirrors scholarship-audit).
const CAPTCHA_WALL_MARKERS = [
  "are you a human",
  "are you human",
  "verify you are human",
  "checking your browser",
  "enable javascript and cookies to continue",
  "ddos-guard",
  "cf-challenge",
  "attention required! | cloudflare",
];
const CAPTCHA_WEAK_MARKERS = ["captcha", "recaptcha", "hcaptcha", "just a moment"];
const CAPTCHA_WALL_MAX_TEXT = 1500;

interface Scholarship {
  id: string;
  name: string;
  description: string | null;
  award_amount: number | null;
  provider: string | null;
  deadline: string | null;
  application_url: string | null;
  is_active: boolean | null;
  pipeline_status: string | null;
  link_status: string | null;
}

interface EligibilityRule {
  id: string;
  scholarship_id: string;
  eligible_schools: string[] | null;
}

interface RunResult {
  scholarship_id: string;
  scholarship_name: string;
  passed: boolean;
  link_status: string;
  reason: string;
}

// Gate 1: deadline must not have already passed. Missing/invalid deadline
// is soft (may be rolling; flagged in the admin console, never removed).
function checkDeadline(deadline: string | null): { ok: boolean; hard?: boolean; reason?: string } {
  if (!deadline) return { ok: false, hard: false, reason: "Missing deadline (kept live; may be rolling)" };
  if (isNaN(new Date(deadline).getTime())) return { ok: false, hard: false, reason: "Invalid deadline (kept live)" };
  if (deadlinePassed(deadline)) return { ok: false, hard: true, reason: `Deadline already passed (${deadline})` };
  return { ok: true };
}

// Gate 2: must resolve to at least one of the 4 niched schools, or be open.
function checkSchoolEligibility(rules: EligibilityRule | null): { ok: boolean; reason?: string } {
  if (!rules) return { ok: true };
  const schools = rules.eligible_schools ?? [];
  if (schools.length === 0) return { ok: true };
  const overlaps = schools.some((s) => HBCU_SCHOOLS.includes(s));
  if (!overlaps) {
    return { ok: false, reason: `Eligible schools (${schools.join(", ")}) don't include Morehouse, Spelman, Clark Atlanta, or Morris Brown` };
  }
  return { ok: true };
}

// Gate 4: description must be a real, substantive write-up — not blank,
// not a placeholder stub. A scholarship is only worth surfacing if a
// student can actually tell what it is and what's required from the
// listing itself.
function checkDescription(description: string | null): { ok: boolean; reason?: string } {
  if (!description || description.trim().length === 0) {
    return { ok: false, reason: "Missing description" };
  }
  if (description.trim().length < MIN_DESCRIPTION_LENGTH) {
    return { ok: false, reason: `Description too thin (${description.trim().length} chars, need ${MIN_DESCRIPTION_LENGTH}+)` };
  }
  const lower = description.toLowerCase();
  const closedPhrase = NOT_CURRENTLY_OPEN_PHRASES.find((p) => lower.includes(p));
  if (closedPhrase) {
    return { ok: false, reason: `Description indicates it isn't currently open ("${closedPhrase}")` };
  }
  return { ok: true };
}

// Gate 3: URL must return a real 200, not be CAPTCHA-walled, and not
// silently redirect off to a generic homepage on a different host.
async function checkLink(url: string | null): Promise<{ ok: boolean; hard?: boolean; status: string; reason?: string }> {
  if (!url) return { ok: false, hard: true, status: "broken", reason: "Missing application URL" };

  let originalHost = "";
  try {
    originalHost = new URL(url).hostname;
  } catch {
    return { ok: false, hard: true, status: "broken", reason: "Malformed application URL" };
  }

  const isAggregator = AGGREGATOR_DOMAINS.some(
    (domain) => originalHost === domain || originalHost.endsWith(`.${domain}`),
  );
  if (isAggregator) {
    return { ok: false, hard: true, status: "aggregator", reason: `Points to a third-party listing site (${originalHost}), not the sponsor's direct application page` };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: { "User-Agent": "Mozilla/5.0 (compatible; ElevaidPipelineBot/1.0)" },
    });
    clearTimeout(timeout);

    if (res.status === 404 || res.status === 410) {
      return { ok: false, hard: true, status: "broken", reason: `URL returns ${res.status}` };
    }
    if (res.status >= 400) {
      return { ok: false, hard: true, status: "broken", reason: `URL returns HTTP ${res.status}` };
    }

    const finalUrl = res.url || url;
    let finalHost = originalHost;
    let finalPath = "";
    try {
      const parsed = new URL(finalUrl);
      finalHost = parsed.hostname;
      finalPath = parsed.pathname;
    } catch {
      // keep defaults
    }

    // Redirected to a different domain's root — almost always means the
    // deep link died and the site bounced us to its homepage.
    if (finalHost !== originalHost && (finalPath === "" || finalPath === "/")) {
      return { ok: false, hard: true, status: "redirected", reason: `Redirected off-site to homepage (${finalHost})` };
    }

    const bodyText = (await res.text()).slice(0, 20000).toLowerCase();
    const readableText = bodyText.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const wallHit = CAPTCHA_WALL_MARKERS.find((m) => bodyText.includes(m))
      ?? (readableText.length < CAPTCHA_WALL_MAX_TEXT ? CAPTCHA_WEAK_MARKERS.find((m) => bodyText.includes(m)) : undefined);
    if (wallHit) {
      return { ok: false, hard: true, status: "captcha", reason: `CAPTCHA / bot-check wall blocks the page ("${wallHit}")` };
    }

    // Same-host redirect to bare root is a softer signal of a dead deep
    // link (e.g. /scholarships/123 -> /), still worth removing.
    if (finalPath === "" || finalPath === "/") {
      const originalPath = (() => {
        try {
          return new URL(url).pathname;
        } catch {
          return "/";
        }
      })();
      if (originalPath !== "/" && originalPath !== "") {
        return { ok: false, hard: true, status: "redirected", reason: "Redirected to site root instead of the scholarship page" };
      }
    }

    return { ok: true, status: "ok" };
  } catch (err) {
    clearTimeout(timeout);
    if (err instanceof Error && err.name === "AbortError") {
      return { ok: false, hard: false, status: "timeout", reason: "Request timed out (kept live; retry next run)" };
    }
    return { ok: false, hard: false, status: "timeout", reason: `URL unreachable, may be transient (kept live): ${String(err)}` };
  }
}

serve(async (req) => {
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

  // This run can take live listings down, so only our own jobs may start it.
  const { data: secret } = await supabase.rpc("pipeline_secret");
  if (typeof secret !== "string" || secret.length < 32) return new Response(JSON.stringify({ error: "Pipeline secret unavailable" }), { status: 500 });
  if (!isPipelineCaller(req.headers, secret, SUPABASE_SERVICE_KEY)) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });

  // Evaluate anything currently live, plus anything new/unevaluated.
  const { data: scholarships, error: fetchError } = await supabase
    .from("scholarships")
    .select("*")
    .or("is_active.eq.true,pipeline_status.eq.pending");

  if (fetchError) {
    return new Response(JSON.stringify({ error: fetchError.message }), { status: 500 });
  }

  if (!scholarships || scholarships.length === 0) {
    await supabase.from("pipeline_logs").insert({
      scholarships_checked: 0,
      scholarships_approved: 0,
      scholarships_quarantined: 0,
      scholarships_deactivated: 0,
      status: "clean",
      notes: "No scholarships to evaluate",
    });
    return new Response(JSON.stringify({ message: "No scholarships to evaluate" }), { status: 200 });
  }

  let approved = 0;
  let quarantined = 0;
  let deactivated = 0;
  const runResults: RunResult[] = [];
  const noteLines: string[] = [];

  for (const scholarship of scholarships as Scholarship[]) {
    // Ensure every scholarship has an eligibility_rules row. Without one,
    // the student dashboard's matching logic silently drops it — it would
    // never surface to anyone even if it passes every other gate.
    const { data: existingRules } = await supabase
      .from("eligibility_rules")
      .select("*")
      .eq("scholarship_id", scholarship.id)
      .maybeSingle();

    let rules = existingRules as EligibilityRule | null;
    if (!rules) {
      const { data: created } = await supabase
        .from("eligibility_rules")
        .insert({
          scholarship_id: scholarship.id,
          eligible_schools: [],
          eligible_majors: [],
          keywords: [],
        })
        .select()
        .single();
      rules = created as EligibilityRule;
    }

    const deadlineCheck = checkDeadline(scholarship.deadline);
    const schoolCheck = checkSchoolEligibility(rules);
    const descriptionCheck = checkDescription(scholarship.description);

    // Don't bother validating the link if the deadline has already fully
    // passed — that's terminal regardless of what the URL does. A missing
    // deadline is NOT terminal: the link still gets checked.
    const isPastDeadline = deadlinePassed(scholarship.deadline);
    const linkCheck = isPastDeadline
      ? { ok: false, hard: false, status: "unchecked", reason: undefined as string | undefined }
      : await checkLink(scholarship.application_url);

    const failureList: QualityFailure[] = [
      ...(deadlineCheck.ok ? [] : [{ reason: deadlineCheck.reason!, hard: deadlineCheck.hard ?? true }]),
      ...(schoolCheck.ok ? [] : [{ reason: schoolCheck.reason!, hard: true }]),
      ...(descriptionCheck.ok ? [] : [{ reason: descriptionCheck.reason!, hard: true }]),
      ...(linkCheck.ok || !linkCheck.reason ? [] : [{ reason: linkCheck.reason, hard: linkCheck.hard ?? true }]),
    ];
    const failures = failureList.map((f) => f.reason);
    const verdict = qualityVerdict(failureList);
    const passed = verdict === "pass";

    if (passed) {
      approved++;
      await supabase
        .from("scholarships")
        .update({
          is_active: true,
          pipeline_status: "approved",
          quarantine_reason: null,
          link_status: "ok",
          link_checked_at: new Date().toISOString(),
        })
        .eq("id", scholarship.id);
    } else if (verdict === "keep") {
      // Soft failures only: log and leave the row exactly as it is. It
      // stays live (or pending) and is re-checked next run.
      noteLines.push(`${scholarship.name}: kept live despite ${failures.join(" | ")}`);
      await supabase.from("pipeline_runs").insert({
        scholarship_id: scholarship.id,
        scholarship_name: scholarship.name,
        passed: false,
        link_status: linkCheck.status,
        reason: `Kept live (soft failures only): ${failures.join(" | ")}`,
      });
      await supabase
        .from("scholarships")
        .update({ link_checked_at: new Date().toISOString() })
        .eq("id", scholarship.id);
      continue;
    } else {
      if (isPastDeadline) deactivated++;
      else quarantined++;
      noteLines.push(`${scholarship.name}: ${failures.join(" | ")}`);

      await supabase.from("pipeline_runs").insert({
        scholarship_id: scholarship.id,
        scholarship_name: scholarship.name,
        passed: false,
        link_status: linkCheck.status,
        reason: failures.join(" | "),
      });

      // Soft-deactivate, never hard-delete: quarantine keeps
      // student_applications links and the audit trail, and an admin can
      // restore the row if the gate was wrong.
      await supabase
        .from("scholarships")
        .update({
          is_active: false,
          pipeline_status: "quarantined",
          quarantine_reason: failures.join(" | ").slice(0, 1000),
          link_status: linkCheck.status === "unchecked" ? (scholarship.link_status ?? "broken") : linkCheck.status,
          link_checked_at: new Date().toISOString(),
        })
        .eq("id", scholarship.id);
      continue;
    }

    runResults.push({
      scholarship_id: scholarship.id,
      scholarship_name: scholarship.name,
      passed,
      link_status: linkCheck.status,
      reason: passed ? "Passed all gates" : failures.join(" | "),
    });
  }

  if (runResults.length > 0) {
    await supabase.from("pipeline_runs").insert(
      runResults.map((r) => ({
        scholarship_id: r.scholarship_id,
        scholarship_name: r.scholarship_name,
        passed: r.passed,
        link_status: r.link_status,
        reason: r.reason,
      })),
    );
  }

  await supabase.from("pipeline_logs").insert({
    scholarships_checked: scholarships.length,
    scholarships_approved: approved,
    scholarships_quarantined: quarantined,
    scholarships_deactivated: deactivated,
    status: quarantined > 0 || deactivated > 0 ? "issues_found" : "clean",
    notes: noteLines.length > 0 ? noteLines.join("\n") : `All ${scholarships.length} scholarships passed`,
  });

  return new Response(
    JSON.stringify({
      checked: scholarships.length,
      approved,
      quarantined,
      deactivated,
    }),
    { status: 200 },
  );
});

