// Catalog-level apply_type coverage for the owner console. Read-only:
// classification writes stay a KJ-approved batch (SQL or audit pipeline),
// never a console button. "Unknown" is the queue, not an error state —
// effort.ts already treats it as standard, never quick.
import { isQuickWin } from './effort.ts';

export interface CoverageRow {
  id: string;
  name: string;
  provider?: string | null;
  deadline?: string | null;
  application_url?: string | null;
  description?: string | null;
  apply_type?: string | null;
  apply_notes?: string | null;
}

export interface ApplyTypeCoverage {
  total: number;            // active rows passed in
  directForm: number;
  accountRequired: number;
  unknown: number;          // null / empty / whitespace
  other: Record<string, number>; // non-canonical values (typos, case drift)
  classifiedPct: number;    // (direct+account)/total, 0 when total=0
  // Ceiling on quick wins before per-student filters (may-qualify,
  // nomination): direct_form rows whose description doesn't demote them.
  quickCeiling: number;
  essayDemoted: number;     // direct_form but essay mention in description
  unknownQueue: CoverageRow[]; // unknown+other, deadline asc, nulls last
}

export function summarizeApplyTypes(rows: CoverageRow[]): ApplyTypeCoverage {
  const other: Record<string, number> = {};
  let directForm = 0, accountRequired = 0, unknown = 0;
  let quickCeiling = 0, essayDemoted = 0;
  const queue: CoverageRow[] = [];
  for (const r of rows) {
    const v = r.apply_type ?? '';
    if (v === 'direct_form') {
      directForm++;
      // Nomination isn't loaded in the console; this is the essay axis only.
      if (isQuickWin({ apply_type: v, description: r.description })) quickCeiling++;
      else essayDemoted++;
    } else if (v === 'account_required') {
      accountRequired++;
    } else if (v.trim() === '') {
      unknown++; queue.push(r);
    } else {
      other[v] = (other[v] ?? 0) + 1; queue.push(r);
    }
  }
  queue.sort((a, b) =>
    (a.deadline ?? '9999-12-31') < (b.deadline ?? '9999-12-31') ? -1
    : (a.deadline ?? '9999-12-31') > (b.deadline ?? '9999-12-31') ? 1 : 0);
  const total = rows.length;
  return {
    total, directForm, accountRequired, unknown, other,
    classifiedPct: total ? Math.round((directForm + accountRequired) / total * 100) : 0,
    quickCeiling, essayDemoted, unknownQueue: queue,
  };
}
