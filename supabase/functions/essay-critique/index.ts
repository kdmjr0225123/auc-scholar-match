// Elevaid Pro: essay critique. Pro critiques; it never rewrites.
//
// Design doc, "Essay critique":
//   1. Student saves the prompt and a draft (or an outline) as an essay draft
//   2. Draft is scored against the prompt and the scholarship's values:
//      answers the prompt, shows specifics, fits values, holds together.
//      Word-limit fit is computed in code.
//   3. Margin notes are tied to exact sentences (re-verified here) and pair a
//      problem with a question that pulls out the student's own details
//   4. A revision round compares against the previous critique
//
// Guardrail: no generated text longer than a short example phrase survives.
// Every note, question and summary passes through enforceNoRewrite against
// the student's own draft before it is stored. The drafts themselves are an
// append-only table, which is the visible "your words" history.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import {
  ESSAY_CATEGORIES,
  PRO_RUBRIC_VERSION,
  clampScore,
  compareScores,
  computeEssayOverall,
  enforceNoRewrite,
  findAnchorSpan,
  wordLimitStatus,
  type EssayCategory,
} from "../_shared/proCoaching.ts";
import { CORS_HEADERS, GROQ_MODEL, HttpError, callModelJson, enforceAiQuota, handleError, jsonResponse, requireProCaller } from "../_shared/pro-runtime.ts";

const NOTE_KINDS = ["vague", "generic", "missing_story", "off_prompt", "strength"] as const;

const SYSTEM_PROMPT = `You are a scholarship essay coach. You critique a college student's draft the way a good teacher writes in the margin. You NEVER rewrite the essay, a paragraph or a sentence, and you never supply sentences for the student to use.

You will get: the essay prompt, the word limit, the scholarship and provider with its description (its values), and the student's draft or outline. If a previous critique is included, this is a revision.

Score each category 0-100 independently:
- answers_prompt: does it answer what was actually asked, all parts of it?
- specificity: concrete moments, names, numbers, sensory detail vs. general claims
- values_fit: does it connect to what this scholarship/provider values, without pandering?
- structure: clear arc, purposeful opening and ending, paragraphs that each earn their place
Don't score length; the platform checks the word limit.

Margin notes: 5 to 10, each tied to an exact sentence or phrase COPIED VERBATIM from the draft.
- kind: "vague" (claim with no detail), "generic" (could be anyone's essay), "missing_story" (tells instead of shows; a moment is missing), "off_prompt" (drifts from the question), or "strength" (keep this; at least one)
- comment: what's wrong or working, one or two sentences
- question: a question only this student can answer, that pulls out their own detail (e.g. "What did you say to her that night?"). Empty for strengths.

Also give 2 to 4 big-picture questions about the whole essay.

If a previous critique is included, name what got stronger and what still needs work, in your own words about the essay, not in rewritten essay text.

Hard rule: do not write any sentence the student could paste into the essay. An example phrase of at most 8 words is the limit. Ask instead of telling.

If the input is an outline, focus notes on which points need a real story and what to ask themselves; score generously on structure only if the outline's order is clear.

Return ONLY JSON:
{
  "scores": { "answers_prompt": <int>, "specificity": <int>, "values_fit": <int>, "structure": <int> },
  "notes": [{ "anchor": "<verbatim>", "kind": "vague|generic|missing_story|off_prompt|strength", "comment": "...", "question": "..." }],
  "questions": ["..."],
  "summary": "<two sentences>",
  "got_stronger": ["..."],
  "still_needs_work": ["..."]
}`;

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });

  try {
    const { userId, admin } = await requireProCaller(req);
    const body = await req.json().catch(() => ({}));
    const essayId = typeof body?.essay_id === "string" ? body.essay_id : null;
    if (!essayId) throw new HttpError(400, "bad_request", "Missing essay.");

    const { data: essay, error: eErr } = await admin
      .from("essays")
      .select("*, scholarships (name, provider, description)")
      .eq("id", essayId)
      .eq("user_id", userId)
      .maybeSingle();
    if (eErr) throw eErr;
    if (!essay) throw new HttpError(404, "not_found", "Essay not found.");

    // Always critique the newest saved draft: the student's own words, as saved.
    const { data: drafts, error: dErr } = await admin
      .from("essay_drafts")
      .select("*")
      .eq("essay_id", essayId)
      .eq("user_id", userId)
      .order("version", { ascending: false })
      .limit(1);
    if (dErr) throw dErr;
    const draft = drafts?.[0];
    if (!draft) throw new HttpError(400, "no_draft", "Save a draft or outline first.");

    // Already critiqued this exact draft? Return it instead of a second model call.
    const { data: existing } = await admin
      .from("essay_critiques")
      .select("*")
      .eq("draft_id", draft.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (existing) return jsonResponse({ critique: existing, cached: true });

    const { data: previous } = await admin
      .from("essay_critiques")
      .select("*")
      .eq("essay_id", essayId)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const text: string = draft.body;
    const lengthStatus = wordLimitStatus(draft.word_count, essay.word_limit);
    const s = essay.scholarships;
    const context = [
      `Prompt: ${essay.prompt}`,
      `Word limit: ${essay.word_limit ?? "none given"} (draft is ${draft.word_count} words)`,
      s ? `Scholarship: ${s.name} from ${s.provider || "unknown provider"}\nAbout it: ${(s.description || "").slice(0, 1500)}` : "Scholarship: not linked",
      `Input type: ${draft.kind}`,
      previous
        ? `Previous critique (draft before this one): scores ${JSON.stringify(previous.scores)}; open issues: ${(previous.notes as any[])
            .filter((n) => n.kind !== "strength")
            .map((n) => n.comment)
            .slice(0, 8)
            .join(" | ")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    await enforceAiQuota(admin, userId, "essay_critique");
    const parsed = await callModelJson(SYSTEM_PROMPT, `${context}\n\nStudent's ${draft.kind}:\n\n${text}`);

    let redactions = 0;
    const guard = (value: unknown, max: number) => {
      const r = enforceNoRewrite(String(value || "").slice(0, max), text);
      redactions += r.redactions;
      return r.text;
    };
    const guardList = (value: unknown, maxItems: number) =>
      (Array.isArray(value) ? value : []).slice(0, maxItems).map((v) => guard(v, 300)).filter(Boolean);

    const scores = Object.fromEntries(ESSAY_CATEGORIES.map((k) => [k, clampScore(parsed?.scores?.[k])])) as Record<EssayCategory, number>;
    const overall = computeEssayOverall(scores, lengthStatus);

    const rawNotes: any[] = Array.isArray(parsed?.notes) ? parsed.notes.slice(0, 14) : [];
    const notes = rawNotes
      .map((n) => ({
        anchor: String(n?.anchor || "").slice(0, 400).trim(),
        kind: (NOTE_KINDS as readonly string[]).includes(n?.kind) ? n.kind : "vague",
        comment: guard(n?.comment, 400),
        question: guard(n?.question, 300),
      }))
      .filter((n) => n.anchor.length >= 3 && n.comment && findAnchorSpan(text, n.anchor) !== null);

    const comparison = previous
      ? {
          previous_overall: previous.overall_score,
          scores: compareScores(previous.scores ?? {}, scores),
          got_stronger: guardList(parsed?.got_stronger, 5),
          still_needs_work: guardList(parsed?.still_needs_work, 5),
        }
      : null;

    const { data: inserted, error: insErr } = await admin
      .from("essay_critiques")
      .insert({
        essay_id: essayId,
        draft_id: draft.id,
        user_id: userId,
        previous_critique_id: previous?.id ?? null,
        scores,
        overall_score: overall,
        notes,
        questions: guardList(parsed?.questions, 4),
        summary: guard(parsed?.summary, 600),
        comparison,
        guardrail: {
          redactions,
          notes_dropped: rawNotes.length - notes.length,
          length_status: lengthStatus,
          word_count: draft.word_count,
          word_limit: essay.word_limit,
        },
        model: `groq/${GROQ_MODEL}`,
        rubric_version: PRO_RUBRIC_VERSION,
      })
      .select()
      .single();
    if (insErr) throw insErr;

    return jsonResponse({ critique: inserted });
  } catch (err) {
    return handleError(err, "essay-critique");
  }
});
