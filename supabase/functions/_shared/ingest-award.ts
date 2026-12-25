// Turns the pre-publish AI run-through's award read of a sponsor page into
// the award-semantics columns on scholarships, so new promotions arrive
// classified (and countable in headline_stats) instead of 'unknown'.
//
// Used by: scholarship-audit (promotion of staged rows). Pure, no I/O, so it
// runs under Deno and under `npm test` (Node).
//
// Fail-closed: anything we can't map confidently becomes a HOLD (the row
// stays in needs_review for an admin) rather than a promotion with guessed
// semantics feeding the public dollar total. The one hard reject is
// high-confidence institutional (block-grant) money, which is not a student
// award at all.

export const MAX_AWARD = 500_000;

export type AwardPeriod = "one_time" | "per_year" | "per_semester" | "total_degree";
export type RecipientType = "student" | "institutional" | "both";

export interface AwardColumns {
  award_period: AwardPeriod;
  renewable: boolean | null;
  renewable_years: number | null;
  amount_min: number | null;
  amount_max: number | null;
  recipient_type: RecipientType;
  service_obligation: boolean;
  service_obligation_note: string | null;
}

export interface AwardClassification {
  /** Null unless the award is fully classified and promotable. */
  columns: AwardColumns | null;
  /** Non-empty = do not promote; keep in needs_review. */
  holdReasons: string[];
  /** Set = hard reject (high-confidence institutional money). */
  rejectReason: string | null;
  /** One line for audit_criteria / the admin console. */
  summary: string;
}

/** Prompt text appended to the run-through so the model returns an "award" object. */
export const AWARD_PROMPT = `- "award": an object describing WHAT THE MONEY IS, read only from the sponsor page's stated award terms (not the listing above, not the scholarship's name). Keys:
  - "period": what the amount covers. "per_year" if the amount is per academic year / annually; "per_semester" if per semester or term; "one_time" if a single payment; "total_degree" if the amount is the total over the whole program/degree. Null if the page does not say. Never guess from the amount's size.
  - "amount_min" and "amount_max": plain numbers in USD (no "$", no commas), or null. A single stated amount: set both to it. A range "$A-$B" or prize tiers: amount_min = lowest, amount_max = highest. "Up to $X": amount_max = X, amount_min = null. "At least $X": amount_min = X, amount_max = null. If the award is "full tuition", a percentage, "varies", or in-kind with no dollar figure, set both to null. Do not total up multi-year amounts yourself; report the figure as stated and let "period" carry the meaning.
  - "renewable": true if the page says the award can be renewed for later years, false if it says one-time/non-renewable, null if not stated.
  - "renewable_years": total years the award can run as an integer (e.g. renewable for up to 4 years = 4), or null if not stated.
  - "recipient_type": "student" if the award is made to/for an individual student, even when the check is sent through their university; "institutional" only if the money is paid to a school or program to distribute at its discretion (block grant); "both" if the page offers distinct student and institutional awards. Null if the page does not make this clear.
  - "service_obligation": true only if recipients must commit to post-graduation service (military service, teaching, health-service corps, working for the sponsor). Internships, mentorship, or attending events are not service obligations. False if no such commitment is stated.
  - "service_obligation_note": if service_obligation is true, one short phrase naming the commitment (e.g. "4 years active-duty service"); otherwise null.
  - "amount_evidence": a short verbatim quote from the page stating the amount and period (under 200 characters), or null if the page states no amount.
  - "confidence": "high", "medium" or "low" -- how clearly the page states these award terms.`;

const slug = (s: unknown) =>
  String(s ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** Coerce an AI amount: number, or strict "$5,000" / "5000.50" string. Undefined = unusable. */
function money(v: unknown): number | null | undefined {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "string") {
    const t = v.trim();
    if (!/^\$?[\d,]+(\.\d{1,2})?$/.test(t)) return undefined;
    v = Number(t.replace(/[$,]/g, ""));
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_AWARD) return undefined;
  return Math.round(n * 100) / 100;
}

function boolOrNull(v: unknown): boolean | null | undefined {
  if (v === null || v === undefined) return null;
  if (typeof v === "boolean") return v;
  const s = slug(v);
  if (s === "true" || s === "yes") return true;
  if (s === "false" || s === "no") return false;
  return undefined;
}

/**
 * Largest money figure in the scraper's staged amount string, as a
 * cross-check hint only ("$1,000-$5,000" -> 5000). Null when the staged
 * string carries no figure ("full tuition", "varies", missing).
 */
export function stagedAmountHint(staged: unknown): number | null {
  if (typeof staged === "number") return Number.isFinite(staged) && staged > 0 ? staged : null;
  if (typeof staged !== "string") return null;
  const hits = [...staged.matchAll(/\$\s*([\d,]+(?:\.\d{1,2})?)/g)]
    .map((m) => Number(m[1].replace(/,/g, "")))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (hits.length) return Math.max(...hits);
  const bare = Number(staged.replace(/,/g, "").trim());
  return Number.isFinite(bare) && bare > 0 ? bare : null;
}

/**
 * @param raw     the AI's "award" object (untrusted)
 * @param staged  the scraper's staged award_amount (cross-check hint only)
 */
export function classifyAward(raw: unknown, staged?: unknown): AwardClassification {
  const hold: string[] = [];
  const r = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : null) as Record<string, unknown> | null;
  if (!r) hold.push("AI did not return award terms");
  const a = r ?? {};

  // Confidence: money feeds the public headline, so missing/low both hold
  // (stricter than eligibility, which only holds on explicit "low").
  const conf = slug(a.confidence);
  if (r && conf !== "high" && conf !== "medium") {
    hold.push(`award terms unclear on the page (confidence "${conf || "missing"}")`);
  }

  // Period
  const periodMap: Record<string, AwardPeriod> = {
    per_year: "per_year", annual: "per_year", annually: "per_year", yearly: "per_year", per_annum: "per_year",
    per_semester: "per_semester", semester: "per_semester", per_term: "per_semester", term: "per_semester",
    one_time: "one_time", single: "one_time", single_payment: "one_time", lump_sum: "one_time",
    total_degree: "total_degree", total: "total_degree", total_program: "total_degree", over_degree: "total_degree",
  };
  const award_period = periodMap[slug(a.period)];
  if (r && !award_period) hold.push(`award period not stated or unrecognized ("${String(a.period ?? "null")}")`);

  // Amounts
  const amount_min = money(a.amount_min);
  const amount_max = money(a.amount_max);
  if (amount_min === undefined) hold.push(`unusable amount_min "${String(a.amount_min)}"`);
  if (amount_max === undefined) hold.push(`unusable amount_max "${String(a.amount_max)}"`);
  if (r && amount_min === null && amount_max === null) {
    hold.push("no dollar amount stated on the page (varies / full tuition / in-kind?)");
  }
  if (typeof amount_min === "number" && typeof amount_max === "number" && amount_min > amount_max) {
    hold.push(`amount range inverted ($${amount_min} > $${amount_max})`);
  }

  // Cross-check against the scraper's figure: >20% disagreement holds.
  // Ranges compare against the ceiling; "up to" against the max.
  const hint = stagedAmountHint(staged);
  const ceiling = typeof amount_max === "number" ? amount_max
    : typeof amount_min === "number" ? amount_min : null;
  if (hint !== null && ceiling !== null && Math.abs(hint - ceiling) / ceiling > 0.2) {
    hold.push(`staged amount $${hint.toLocaleString()} disagrees with page amount $${ceiling.toLocaleString()}`);
  }

  // Renewable
  const renewable = boolOrNull(a.renewable);
  if (renewable === undefined) hold.push(`unusable renewable "${String(a.renewable)}"`);
  let renewable_years: number | null = null;
  if (a.renewable_years !== null && a.renewable_years !== undefined) {
    const y = Number(a.renewable_years);
    if (!Number.isInteger(y) || y < 1 || y > 8) hold.push(`unusable renewable_years "${String(a.renewable_years)}"`);
    else renewable_years = y;
  }
  if (renewable === false && renewable_years !== null) hold.push("renewable_years set but award is not renewable");
  if (award_period === "one_time" && renewable === true) hold.push("one-time award marked renewable");

  // Recipient
  const recipientMap: Record<string, RecipientType> = {
    student: "student", individual: "student",
    institutional: "institutional", institution: "institutional", school: "institutional",
    both: "both",
  };
  const recipient_type = recipientMap[slug(a.recipient_type)];
  if (r && !recipient_type) hold.push(`recipient type not stated or unrecognized ("${String(a.recipient_type ?? "null")}")`);

  // Service obligation: disclosure field, must be an explicit boolean.
  const service = boolOrNull(a.service_obligation);
  if (r && typeof service !== "boolean") hold.push("service obligation not classified");
  const noteRaw = typeof a.service_obligation_note === "string" ? a.service_obligation_note.trim() : "";
  if (service === true && !noteRaw) hold.push("service obligation flagged without a note naming the commitment");

  const evidence = typeof a.amount_evidence === "string" && a.amount_evidence.trim()
    ? ` — "${a.amount_evidence.trim().slice(0, 200)}"` : "";

  // Institutional money is not a student award: reject when certain,
  // hold for a human confirm when only medium confidence.
  if (recipient_type === "institutional" && hold.length === 0) {
    if (conf === "high") {
      return { columns: null, holdReasons: [], rejectReason: `institutional/block-grant money, not a student award${evidence}`, summary: "institutional recipient" };
    }
    hold.push(`page suggests institutional/block-grant money -- confirm before rejecting${evidence}`);
  }

  if (hold.length || !award_period || !recipient_type || typeof service !== "boolean"
      || amount_min === undefined || amount_max === undefined) {
    return { columns: null, holdReasons: hold, rejectReason: null, summary: `unclassified: ${hold.join("; ")}` };
  }

  const columns: AwardColumns = {
    award_period,
    renewable: renewable ?? null,
    renewable_years,
    amount_min,
    amount_max,
    recipient_type,
    service_obligation: service,
    service_obligation_note: service ? noteRaw.slice(0, 300) : null,
  };
  const amt = amount_min !== null && amount_max !== null && amount_min !== amount_max
    ? `$${amount_min.toLocaleString()}–$${amount_max.toLocaleString()}`
    : `$${(amount_max ?? amount_min ?? 0).toLocaleString()}${amount_min === null ? " max" : amount_max === null ? " min" : ""}`;
  const summary = `${amt} ${award_period.replace("_", " ")}`
    + `${renewable ? `, renewable${renewable_years ? ` ${renewable_years}y` : ""}` : ""}`
    + `, ${recipient_type}${service ? `, service: ${columns.service_obligation_note}` : ""}${evidence}`;
  return { columns, holdReasons: [], rejectReason: null, summary };
}
