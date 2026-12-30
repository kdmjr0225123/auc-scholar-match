// Email consent for new-scholarship postings.
//
// KJ, Dec 30 2026: ask new users at signup, unchecked by default.
// Emails are OFF pending a mailing address — this captures and stores
// consent only. Nothing here sends mail or activates an email service.
//
// Storage today (no migration required):
// - auth user_metadata: email_opt_in_new_scholarships (boolean) and
//   email_consent_at (ISO timestamp of the choice).
// - student_profiles.email_opt_out (existing column): the senders
//   (match-digest, scholarship-reminders) already skip opt-outs, so
//   "did not opt in" maps to email_opt_out = true.
// A migration adding explicit consent columns to student_profiles is
// prepared in supabase/migrations/ and needs KJ's approval to apply;
// code does not depend on it yet.

export const EMAIL_CONSENT_QUESTION =
  'Email me about new scholarship postings that match my profile.';

export interface EmailConsentChoice {
  email_opt_in_new_scholarships: boolean;
  email_consent_at: string;
}

export function emailConsentChoice(optIn: boolean, now: Date = new Date()): EmailConsentChoice {
  return {
    email_opt_in_new_scholarships: optIn,
    email_consent_at: now.toISOString(),
  };
}

/** Read the recorded choice from auth user_metadata. Null = never asked. */
export function emailOptInFromMetadata(
  metadata: Record<string, unknown> | null | undefined,
): boolean | null {
  const value = metadata?.email_opt_in_new_scholarships;
  return typeof value === 'boolean' ? value : null;
}

/**
 * Map a consent choice to the existing student_profiles.email_opt_out
 * column. Only an explicit opt-in clears the opt-out; no recorded
 * choice (null) stays opted out.
 */
export function emailOptOutForChoice(optIn: boolean | null): boolean {
  return optIn !== true;
}
