// What an invited student sees before they have told us their GPA.
//
// We only promise what is true for anyone at a 2.8 or higher, so the matcher
// runs at exactly 2.8: an award that needs a 3.0 is left out until the student
// enters their real GPA. Awards we can't fully check are left out as well.
import { checkEligibility, type RulesLike, type ScholarshipLike, type StudentLike } from './eligibility.ts';

export const PREVIEW_GPA = 2.8;

export interface PreviewScholarship extends ScholarshipLike {
  award_amount: number | string | null;
  rules: RulesLike | null;
}

export function previewMatches(
  student: Omit<StudentLike, 'gpa'>,
  scholarships: PreviewScholarship[],
  now: Date = new Date(),
): { count: number; total: number } {
  let count = 0;
  let total = 0;
  for (const s of scholarships) {
    const r = checkEligibility({ ...student, gpa: PREVIEW_GPA }, s.rules, s, now);
    // A label ("Women only", "For grad school", "Needs campus nomination") means
    // the student still has something to judge, so it isn't a promise we can make.
    if (!r.eligible || r.mayQualify || r.labels.length > 0) continue;
    count += 1;
    total += Number(s.award_amount) || 0;
  }
  return { count, total };
}
