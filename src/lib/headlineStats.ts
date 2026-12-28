// Single source for landing headline copy. The dollar total counts
// amount-verified (classified) student awards only, so it always pairs
// with classifiedCount. activeCount is a different, larger set and is
// only ever labeled as active listings — never beside the total as if
// the total covered all of them. Regression guard for the 59-vs-68
// mismatch seen live 2026-12-24.

export interface HeadlineStats {
  totalPerYear: number;
  classifiedCount: number;
  activeCount: number;
}

export const HERO_PROOF_FALLBACK =
  'Free always for AUC students · matches in ~2 minutes';

export function heroProof(stats: HeadlineStats | null): string {
  if (!stats || stats.totalPerYear <= 0) return HERO_PROOF_FALLBACK;
  return `$${Math.round(stats.totalPerYear).toLocaleString()} in verified student awards open now across ${stats.classifiedCount} scholarships and paid summer programs · Free always for students`;
}

/** Null while loading — caller renders a skeleton, never a dash. */
export function statHeroValue(stats: HeadlineStats | null): string | null {
  if (!stats) return null;
  return `$${Math.round(stats.totalPerYear).toLocaleString()}`;
}

export function statHeroLabel(stats: HeadlineStats | null): string {
  if (!stats) return 'Verified student awards open now, per year';
  return `Verified student awards open now, per year · ${stats.classifiedCount} amount-verified`;
}

/** Null while loading — caller renders a skeleton, never a dash. */
export function activeListingsValue(stats: HeadlineStats | null): string | null {
  if (!stats) return null;
  return String(stats.activeCount);
}

export function activeListingsLabel(stats: HeadlineStats | null): string {
  if (!stats) return 'Active listings';
  if (stats.classifiedCount >= stats.activeCount) {
    return 'Active listings, all amount-verified';
  }
  return `Active listings · ${stats.classifiedCount} amount-verified`;
}

/**
 * Example match cards render wherever live examples exist — generic
 * landing and every school page alike. School pages must not skip
 * them (regression guard, live-tour flag 2026-12-24).
 */
export function shouldShowExamples(previewCount: number): boolean {
  return previewCount > 0;
}
