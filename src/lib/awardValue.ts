// One award-value normalization rule, client side. Mirrors
// award_per_year_value() in the credibility migration: public totals
// (landing headline, match preview) count classified student awards only,
// normalized to per-year value at the conservative range floor. The
// dashboard personal total uses this when known and falls back to
// award_amount for unclassified matches, so a student's own estimate
// doesn't vanish while classification is incomplete — that split is
// intentional.

export interface AwardLike {
  award_amount?: number | null;
  award_period?: string | null;
  amount_min?: number | null;
  amount_max?: number | null;
  recipient_type?: string | null;
  renewable_years?: number | null;
}

/** Per-year value, conservative (range floor). Null = unclassified/institutional. */
export function awardPerYearValue(s: AwardLike): number | null {
  if (s.recipient_type !== 'student' && s.recipient_type !== 'both') return null;
  const base = s.amount_min ?? s.award_amount ?? null;
  if (base == null) return null;
  switch (s.award_period) {
    case 'per_year': case 'one_time': return base;
    case 'per_semester': return base * 2;
    case 'total_degree': return base / (s.renewable_years ?? 4);
    default: return null;
  }
}

/** Card label suffix: "/yr", "one-time", "total", or "" when unknown. */
export function awardPeriodLabel(s: AwardLike): string {
  switch (s.award_period) {
    case 'per_year': return '/yr';
    case 'per_semester': return '/semester';
    case 'one_time': return ' one-time';
    case 'total_degree': return ' total';
    default: return '';
  }
}
