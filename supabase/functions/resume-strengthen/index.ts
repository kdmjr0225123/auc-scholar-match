// Elevaid Pro: resume strengthening for ONE scholarship.
//
// The free resume-review grades a resume in general. This one asks a narrower
// question: for this scholarship, does the resume show what the provider is
// looking for? Flow (design doc, "Resume and CV strengthening"):
//   1. Student picks a scholarship and uses their profile PDF or pastes text
//   2. Each criterion (field, service, leadership, GPA, need) is mapped to
//      resume lines, quoted verbatim and re-verified here
//   3. Gaps, weak lines and missing evidence are flagged, ranked by impact,
//      each with why it matters for THIS scholarship
//   4. Show-or-omit GPA advice is computed in code, not by the model
//   5. On a re-check, the previous review is compared and improvements named
//
// It coaches; it doesn't write. Fix guidance passes through the same
// no-rewrite guardrail as essay critique.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getDocumentProxy } from "https://esm.sh/unpdf@0.12.1";
import { extractResumeLayoutText } from "../_shared/resume-text.ts";
import {
  CRITERION_KEYS,
  RESUME_RUBRIC_VERSION,
  adviseGpa,
  compareScores,
  computeFitScore,
  criterionLabel,
  deriveScholarshipCriteria,
  dropNeedAdvice,
  enforceNoRewrite,
  findAnchorSpan,
  scoredCriteria,
  type CoverageStatus,
  type CriterionCoverage,
  type CriterionKey,
} from "../_shared/proCoaching.ts";
import { classYearFor } from "../_shared/eligibility.ts";
import { CORS_HEADERS, GROQ_MODEL, HttpError, callModelJson, enforceAiQuota, handleError, jsonResponse, requireProCaller } from "../_shared/pro-runtime.ts";

const MAX_RESUME_CHARS = 12_000;
const IMPACTS = ["high", "medium", "low"] as const;
const FLAG_KINDS = ["gap", "weak_line", "missing_evidence"] as const;
const COVERAGE = ["strong", "weak", "missing"] as const;
const COVERAGE_POINTS: Record<CoverageStatus, number> = { strong: 100, weak: 50, missing: 0 };

const SYSTEM_PROMPT = `You are a scholarship coach reviewing a college student's resume against ONE specific scholarship. You coach; you never write the resume for them.

You will get: the scholarship (name, provider, description), the criteria it cares about with how strongly (stated = in its verified rules, implied = in its description, not_mentioned), the student's context, and their resume text. If a previous review is included, the student has since edited the resume.

Tasks:
1. For each criterion, decide coverage: "strong" (clear, specific evidence), "weak" (present but vague, buried or unquantified), or "missing". Quote up to 3 resume lines that are the evidence, copied EXACTLY character-for-character.
2. Flag what would most raise this student's chances for THIS scholarship, ranked by impact. Kinds: "gap" (criterion the resume doesn't address), "weak_line" (a line that undersells relevant work), "missing_evidence" (a claim with no number, scope or result). Every flag says why it matters for this scholarship specifically.
3. If a previous review is included, list the indexes of previous flags the new resume resolves.

Rules:
- Never write replacement bullets, sentences or summaries. In "how_to_fix", say what to add or change and ask for the detail only the student knows (for example: "Add how many volunteers you coordinated and over what period"). An example phrase of at most 8 words is fine.
- Anchors must be copied verbatim from the resume. If a flag is a gap with nothing to point at, use an empty anchor.
- Never flag a criterion marked not_mentioned as a gap: the listing doesn't ask for it. Never flag financial need, mention it in the summary, or tell the student to put it on a resume; it belongs on the application form.
- Don't judge GPA display; the platform handles it.
- Be specific to what's on the page and to this scholarship. Encouraging but honest.

Return ONLY JSON:
{
  "criteria": [{ "key": "field|service|leadership|gpa|need", "coverage": "strong|weak|missing", "evidence": ["<verbatim line>"], "note": "<one sentence>" }],
  "flags": [{ "kind": "gap|weak_line|missing_evidence", "criterion": "field|service|leadership|gpa|need", "impact": "high|medium|low", "anchor": "<verbatim or empty>", "issue": "<what's wrong>", "why": "<why it matters for this scholarship>", "how_to_fix": "<guidance, not text>" }],
  "resolved_previous_flags": [<index>],
  "summary": "<two sentences on fit for this scholarship>"
}
Give up to 8 flags. Fewer is right when the resume already covers what is asked; don't invent problems.`;

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value as string) ? (value as T) : fallback;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });

  try {
    const { userId, admin } = await requireProCaller(req);
    const body = await req.json().catch(() => ({}));
    const scholarshipId = typeof body?.scholarship_id === "string" ? body.scholarship_id : null;
    const pastedText = typeof body?.resume_text === "string" ? body.resume_text.trim() : "";
    const previousReviewId = typeof body?.previous_review_id === "string" ? body.previous_review_id : null;
    if (!scholarshipId) throw new HttpError(400, "bad_request", "Pick a scholarship first.");

    const { data: scholarship, error: sErr } = await admin
      .from("scholarships")
      .select("*, eligibility_rules (*)")
      .eq("id", scholarshipId)
      .eq("is_active", true)
      .maybeSingle();
    if (sErr) throw sErr;
    if (!scholarship) throw new HttpError(404, "not_found", "That scholarship isn't available anymore.");
    const rules = Array.isArray(scholarship.eligibility_rules) ? scholarship.eligibility_rules[0] ?? null : scholarship.eligibility_rules;

    const { data: profile, error: pErr } = await admin
      .from("student_profiles")
      .select("resume_url, major, school, graduation_year, gpa")
      .eq("user_id", userId)
      .maybeSingle();
    if (pErr) throw pErr;

    // Resume text: pasted wins; otherwise the profile PDF.
    let resumeText = "";
    let resumeSource: "pasted" | "profile_pdf" = "pasted";
    if (pastedText) {
      resumeText = pastedText;
    } else {
      resumeSource = "profile_pdf";
      const path: string | null = profile?.resume_url ?? null;
      if (!path) throw new HttpError(400, "no_resume", "Paste your resume, or upload a PDF on your Profile page.");
      if ((path.split(".").pop() || "").toLowerCase() !== "pdf") {
        throw new HttpError(400, "unsupported_format", "Your profile resume isn't a PDF. Paste the text instead.");
      }
      const { data: blob, error: dErr } = await admin.storage.from("resumes").download(path);
      if (dErr || !blob) throw dErr || new Error("Could not download resume file.");
      const pdf = await getDocumentProxy(new Uint8Array(await blob.arrayBuffer()));
      resumeText = (await extractResumeLayoutText(pdf)).trim();
    }
    if (resumeText.length < 40) {
      throw new HttpError(400, "empty_text", "We couldn't read enough text. Paste your resume text instead.");
    }
    resumeText = resumeText.slice(0, MAX_RESUME_CHARS);

    let previous: any = null;
    if (previousReviewId) {
      const { data } = await admin
        .from("scholarship_resume_reviews")
        .select("*")
        .eq("id", previousReviewId)
        .eq("user_id", userId)
        .eq("scholarship_id", scholarshipId)
        .maybeSingle();
      previous = data;
    }

    const criteria = deriveScholarshipCriteria({
      name: scholarship.name,
      description: scholarship.description,
      min_gpa: rules?.min_gpa ?? scholarship.min_gpa ?? null,
      fields: rules?.fields ?? [],
      eligible_majors: rules?.eligible_majors ?? [],
      keywords: rules?.keywords ?? [],
    });
    const gpaAdvice = adviseGpa(profile?.gpa ?? null, rules?.min_gpa ?? scholarship.min_gpa ?? null);

    const studentContext = `Student: ${profile?.major || "undeclared"} major at ${profile?.school || "their school"}, ${profile?.graduation_year ? `${classYearFor(profile.graduation_year)}, class of ${profile.graduation_year}` : "class year unknown"}.`;
    const scholarshipContext = [
      `Scholarship: ${scholarship.name}`,
      `Provider: ${scholarship.provider || "unknown"}`,
      `Description: ${(scholarship.description || "").slice(0, 2000)}`,
      `Criteria: ${criteria.map((c) => `${c.key} (${c.emphasis}${c.detail ? `: ${c.detail}` : ""})`).join("; ")}`,
    ].join("\n");
    const previousContext = previous
      ? `\n\nPrevious review flags (by index):\n${(previous.flags as any[]).map((f, i) => `${i}: [${f.kind}/${f.criterion}] ${f.issue}`).join("\n")}`
      : "";

    await enforceAiQuota(admin, userId, "resume_strengthen");
    const parsed = await callModelJson(
      SYSTEM_PROMPT,
      `${scholarshipContext}\n\n${studentContext}${previousContext}\n\nResume text:\n\n${resumeText}`,
    );

    // --- Validate and verify -------------------------------------------------
    let redactions = 0;
    const guard = (text: unknown, max: number) => {
      const r = enforceNoRewrite(String(text || "").slice(0, max), resumeText);
      redactions += r.redactions;
      return r.text;
    };

    const rawCriteria: any[] = Array.isArray(parsed?.criteria) ? parsed.criteria : [];
    const criteriaMap = criteria.map((c) => {
      const m = rawCriteria.find((x) => x?.key === c.key) ?? {};
      const evidence = (Array.isArray(m.evidence) ? m.evidence : [])
        .map((e: unknown) => String(e || "").slice(0, 300))
        .filter((e: string) => e.trim().length >= 3 && findAnchorSpan(resumeText, e) !== null)
        .slice(0, 3);
      let coverage = pick(m.coverage, COVERAGE, "missing");
      // "strong" with no verifiable evidence isn't strong.
      if (coverage === "strong" && evidence.length === 0) coverage = "weak";
      return { ...c, label: criterionLabel(c.key), coverage, evidence, note: c.key === "need" ? "" : guard(m.note, 300) };
    });

    const askable = new Set(scoredCriteria(criteria, gpaAdvice.decision).map((c) => c.key));
    let anchorsDropped = 0;
    const flags = (Array.isArray(parsed?.flags) ? parsed.flags : [])
      .slice(0, 12)
      .map((f: any) => {
        const rawAnchor = String(f?.anchor || "").slice(0, 300).trim();
        const anchor = rawAnchor && findAnchorSpan(resumeText, rawAnchor) ? rawAnchor : "";
        if (rawAnchor && !anchor) anchorsDropped++;
        return {
          kind: pick(f?.kind, FLAG_KINDS, "gap"),
          criterion: pick(f?.criterion, CRITERION_KEYS, "field") as CriterionKey,
          impact: pick(f?.impact, IMPACTS, "medium"),
          anchor,
          issue: guard(f?.issue, 300),
          why: guard(f?.why, 400),
          how_to_fix: guard(f?.how_to_fix, 400),
        };
      })
      .filter((f: any) => f.issue && f.criterion !== "need")
      // A gap in something the listing never asks for, or that a resume can't
      // show, isn't a gap.
      .filter((f: any) => f.kind !== "gap" || askable.has(f.criterion))
      .sort((a: any, b: any) => IMPACTS.indexOf(a.impact) - IMPACTS.indexOf(b.impact))
      .slice(0, 8);

    const coverage: CriterionCoverage[] = criteriaMap.map((c) => ({ key: c.key, status: c.coverage }));
    const fitScore = computeFitScore(criteria, coverage, gpaAdvice.decision);

    let improvement: Record<string, unknown> | null = null;
    if (previous) {
      // Rescore the earlier check with today's formula, so a change in the
      // formula never shows up as the student improving or slipping.
      const prevMap = previous.criteria_map as any[];
      const prevFit = computeFitScore(prevMap, prevMap.map((c) => ({ key: c.key, status: c.coverage })), previous.gpa_advice?.decision);
      const prevPoints = Object.fromEntries((previous.criteria_map as any[]).map((c) => [c.key, COVERAGE_POINTS[c.coverage as CoverageStatus] ?? 0]));
      const nextPoints = Object.fromEntries(criteriaMap.map((c) => [c.key, COVERAGE_POINTS[c.coverage]]));
      const resolvedIdx = new Set<number>(
        (Array.isArray(parsed?.resolved_previous_flags) ? parsed.resolved_previous_flags : [])
          .map(Number)
          .filter((n: number) => Number.isInteger(n) && n >= 0 && n < (previous.flags as any[]).length),
      );
      improvement = {
        fit_from: prevFit ?? 0,
        fit_to: fitScore ?? 0,
        criteria: compareScores(prevPoints, nextPoints, 1),
        resolved_flags: (previous.flags as any[]).filter((_, i) => resolvedIdx.has(i)).map((f) => f.issue),
      };
    }

    const summary = dropNeedAdvice(guard(parsed?.summary, 600));

    const { data: inserted, error: insErr } = await admin
      .from("scholarship_resume_reviews")
      .insert({
        user_id: userId,
        scholarship_id: scholarshipId,
        previous_review_id: previous?.id ?? null,
        resume_source: resumeSource,
        resume_text: resumeText,
        // The column can't be null; the app recomputes from criteria_map and
        // shows no score when the listing gives nothing to score on.
        fit_score: fitScore ?? 0,
        criteria_map: criteriaMap,
        flags,
        gpa_advice: gpaAdvice,
        improvement,
        summary,
        guardrail: { redactions, anchors_dropped: anchorsDropped },
        model: `groq/${GROQ_MODEL}`,
        rubric_version: RESUME_RUBRIC_VERSION,
      })
      .select()
      .single();
    if (insErr) throw insErr;

    return jsonResponse({ review: inserted });
  } catch (err) {
    return handleError(err, "resume-strengthen");
  }
});
