// What a student should do next on one application in the Pro hub.
// Pure so it can be unit-tested; ProHub supplies the rows.

export interface NextStepInput {
  applied: boolean;
  /** Latest resume check for this scholarship, or null if never checked. */
  review: { highImpactFlags: number; rechecked: boolean } | null;
  hasEssay: boolean;
  /** Overall score of the latest critique, or null if none yet. */
  latestCritique: number | null;
}

export interface NextStep {
  action: 'resume' | 'essay' | 'none';
  text: string;
}

/**
 * The resume check always returns at least three flags, so "fix every flag"
 * can never finish. Only high-impact flags hold a student on the resume, and
 * only until they have re-checked once; after that the essay comes next.
 */
export function nextStepFor(a: NextStepInput): NextStep {
  if (a.applied) return { action: 'none', text: 'Applied. Report the outcome on your dashboard when you hear back.' };
  if (!a.review) return { action: 'resume', text: 'Next: check your resume for this scholarship' };
  if (a.review.highImpactFlags > 0 && !a.review.rechecked) {
    const n = a.review.highImpactFlags;
    return { action: 'resume', text: `Next: fix ${n} high-impact resume ${n === 1 ? 'issue' : 'issues'}, then check again` };
  }
  if (!a.hasEssay) return { action: 'essay', text: 'Next: start your essay, if this one asks for it' };
  if (a.latestCritique === null) return { action: 'essay', text: 'Next: write a draft and get a critique' };
  return { action: 'essay', text: `Next: revise your essay. Last critique: ${a.latestCritique}` };
}
