// Public (no-account) match preview on the landing page.
//
// The estimate is computed server-side by the public_match_preview RPC
// (supabase/migrations/20261223130000_public_match_preview.sql), which
// returns only aggregates + up to three example scholarships — never the
// catalog. This module owns the input vocabulary shared with that RPC and
// validates its response before the UI trusts it.
//
// GPA is collected as a band, never an exact value, and the RPC matches
// against the band's LOWER bound, so the count is conservative: a student
// at the top of their band may qualify for more than the preview shows.
// Class year is not collected, so class-year / grad-school restrictions
// can't be checked — the UI labels the result an estimate for that reason.

export const PREVIEW_SCHOOLS = [
  { value: 'morehouse', label: 'Morehouse' },
  { value: 'spelman', label: 'Spelman' },
  { value: 'clark_atlanta', label: 'Clark Atlanta' },
  { value: 'morris_brown', label: 'Morris Brown' },
] as const;

export type PreviewSchool = (typeof PREVIEW_SCHOOLS)[number]['value'];

export const GPA_BANDS = [
  { value: 'under_2_5', label: 'Under 2.5', lowerBound: 0 },
  { value: '2_5_to_2_99', label: '2.5 – 2.99', lowerBound: 2.5 },
  { value: '3_0_to_3_49', label: '3.0 – 3.49', lowerBound: 3.0 },
  { value: '3_5_plus', label: '3.5 or above', lowerBound: 3.5 },
] as const;

export type GpaBand = (typeof GPA_BANDS)[number]['value'];

export function isPreviewSchool(v: string): v is PreviewSchool {
  return PREVIEW_SCHOOLS.some((s) => s.value === v);
}

export function isGpaBand(v: string): v is GpaBand {
  return GPA_BANDS.some((b) => b.value === v);
}

export interface MatchPreviewExample {
  name: string;
  award_amount: number;
  deadline: string | null;
}

export interface MatchPreviewResult {
  /** Confirmed matches (every checkable criterion met, nothing left to verify). */
  matchCount: number;
  /** Per-year normalized total across confirmed matches, classified
   *  student awards only (unclassified rows never count publicly). */
  totalAmount: number;
  /** Matches that depend on identity criteria we can't check anonymously. */
  mayQualifyCount: number;
  /** Up to three confirmed matches, soonest deadline first, classified only.
   *  Example amounts arrive as `award_amount`. */
  examples: MatchPreviewExample[];
}

function nonNegInt(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.trunc(n) : null;
}

/** Parse the RPC's jsonb payload; returns null for anything malformed. */
export function parseMatchPreview(data: unknown): MatchPreviewResult | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const matchCount = nonNegInt(d.match_count);
  const totalAmount = nonNegInt(d.total_amount);
  const mayQualifyCount = nonNegInt(d.may_qualify_count) ?? 0;
  if (matchCount === null || totalAmount === null) return null;

  const examples: MatchPreviewExample[] = [];
  if (Array.isArray(d.examples)) {
    for (const raw of d.examples) {
      if (!raw || typeof raw !== 'object') continue;
      const e = raw as Record<string, unknown>;
      const amount = nonNegInt(e.award_amount);
      if (typeof e.name !== 'string' || e.name.trim() === '' || amount === null) continue;
      examples.push({
        name: e.name,
        award_amount: amount,
        deadline: typeof e.deadline === 'string' ? e.deadline : null,
      });
      if (examples.length === 3) break;
    }
  }
  return { matchCount, totalAmount, mayQualifyCount, examples };
}
