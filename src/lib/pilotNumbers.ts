// Pilot numbers aggregation: anonymous totals for the school pitch
// ("students applied for $X and won $Y"), split Pro vs free and by school.
//
// Pure functions only — PilotPanel fetches rows under admin RLS and hands
// them here, so the math is unit-testable and no individual student is
// ever rendered by the panel. Won dollars are always *reported* won:
// outcomes only exist where a student answered the prompt, so every won
// figure travels with its response count.

export type OutcomeKind = 'won' | 'lost' | 'waitlisted' | 'no_response';

export interface PilotProfile { user_id: string; school: string | null }
export interface PilotApplication { user_id: string; award_amount: number | null }
export interface PilotOutcome {
  user_id: string;
  outcome: OutcomeKind;
  award_amount_snapshot: number | string | null;
}
export interface PilotEntitlement { user_id: string; expires_at: string | null }

export interface CohortTotals {
  students: number;
  /** Current confirmed matches recomputed across the cohort's profiles. */
  matches: number;
  studentsWithMatch: number;
  markedApplied: number;
  studentsApplied: number;
  dollarsApplied: number;
  outcomesReported: number;
  won: number;
  /** Reported won dollars; only as complete as outcomesReported. */
  dollarsWon: number;
}

export interface PilotNumbers {
  all: CohortTotals;
  pro: CohortTotals;
  free: CohortTotals;
  bySchool: { school: string; totals: CohortTotals }[];
}

const blank = (): CohortTotals => ({
  students: 0, matches: 0, studentsWithMatch: 0,
  markedApplied: 0, studentsApplied: 0, dollarsApplied: 0,
  outcomesReported: 0, won: 0, dollarsWon: 0,
});

const amount = (v: number | string | null | undefined): number => {
  const n = typeof v === 'string' ? Number(v) : v ?? 0;
  return Number.isFinite(n) ? n : 0;
};

export function isProNow(entitlements: PilotEntitlement[], now = new Date()): Set<string> {
  const pro = new Set<string>();
  for (const e of entitlements) {
    if (!e.expires_at || new Date(e.expires_at) > now) pro.add(e.user_id);
  }
  return pro;
}

/**
 * matchCounts: user_id -> current confirmed-match count, recomputed by the
 * caller with the shared eligibility engine (matches shown historically
 * aren't stored; PostHog events are anonymous). Students missing from the
 * map count as zero matches.
 */
export function aggregatePilotNumbers(input: {
  profiles: PilotProfile[];
  applications: PilotApplication[];
  outcomes: PilotOutcome[];
  entitlements: PilotEntitlement[];
  matchCounts: Map<string, number>;
  now?: Date;
}): PilotNumbers {
  const proIds = isProNow(input.entitlements, input.now);
  const schoolOf = new Map(input.profiles.map(p => [p.user_id, p.school || 'unknown']));

  const cohorts = new Map<string, CohortTotals>();
  const cohort = (key: string): CohortTotals => {
    let c = cohorts.get(key);
    if (!c) { c = blank(); cohorts.set(key, c); }
    return c;
  };
  // Every row lands in: all, its Pro/free cohort, and its school cohort.
  const bucketsFor = (userId: string): CohortTotals[] => [
    cohort('all'),
    cohort(proIds.has(userId) ? 'pro' : 'free'),
    cohort(`school:${schoolOf.get(userId) ?? 'unknown'}`),
  ];

  for (const p of input.profiles) {
    const matches = input.matchCounts.get(p.user_id) ?? 0;
    for (const c of bucketsFor(p.user_id)) {
      c.students += 1;
      c.matches += matches;
      if (matches > 0) c.studentsWithMatch += 1;
    }
  }

  const appliedStudents = new Map<string, Set<string>>();
  for (const a of input.applications) {
    for (const c of bucketsFor(a.user_id)) {
      c.markedApplied += 1;
      c.dollarsApplied += amount(a.award_amount);
    }
    for (const key of ['all', proIds.has(a.user_id) ? 'pro' : 'free', `school:${schoolOf.get(a.user_id) ?? 'unknown'}`]) {
      let set = appliedStudents.get(key);
      if (!set) { set = new Set(); appliedStudents.set(key, set); }
      set.add(a.user_id);
    }
  }
  for (const [key, set] of appliedStudents) cohort(key).studentsApplied = set.size;

  for (const o of input.outcomes) {
    for (const c of bucketsFor(o.user_id)) {
      c.outcomesReported += 1;
      if (o.outcome === 'won') {
        c.won += 1;
        c.dollarsWon += amount(o.award_amount_snapshot);
      }
    }
  }

  const bySchool = [...cohorts.entries()]
    .filter(([key]) => key.startsWith('school:'))
    .map(([key, totals]) => ({ school: key.slice('school:'.length), totals }))
    .sort((a, b) => b.totals.students - a.totals.students || a.school.localeCompare(b.school));

  return { all: cohort('all'), pro: cohort('pro'), free: cohort('free'), bySchool };
}

const CSV_COLUMNS: [string, (c: CohortTotals) => number][] = [
  ['students', c => c.students],
  ['current_matches', c => c.matches],
  ['students_with_match', c => c.studentsWithMatch],
  ['marked_applied', c => c.markedApplied],
  ['students_applied', c => c.studentsApplied],
  ['dollars_applied', c => c.dollarsApplied],
  ['outcomes_reported', c => c.outcomesReported],
  ['won', c => c.won],
  ['dollars_won_reported', c => c.dollarsWon],
];

export function pilotNumbersCsv(numbers: PilotNumbers): string {
  const rows: [string, CohortTotals][] = [
    ['all_students', numbers.all],
    ['pro', numbers.pro],
    ['free', numbers.free],
    ...numbers.bySchool.map(({ school, totals }) => [`school_${school}`, totals] as [string, CohortTotals]),
  ];
  const header = ['cohort', ...CSV_COLUMNS.map(([name]) => name)].join(',');
  const lines = rows.map(([label, totals]) =>
    [label, ...CSV_COLUMNS.map(([, get]) => String(get(totals)))].join(','));
  return [header, ...lines].join('\n') + '\n';
}
