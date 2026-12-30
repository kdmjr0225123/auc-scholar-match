-- Email consent capture for new-scholarship postings (KJ, Dec 30 2026).
--
-- STATUS: prepared, NOT applied. Applying this migration needs KJ's
-- approval (no live DB migrations without his yes). The app does not
-- depend on these columns yet: consent is stored in auth user_metadata
-- (email_opt_in_new_scholarships + email_consent_at) and mapped onto
-- the existing student_profiles.email_opt_out column, which the
-- match-digest / scholarship-reminders senders already respect.
--
-- Emails remain OFF pending a mailing address. This migration only
-- gives consent a first-class home on the profile row; it sends
-- nothing and activates no email service.
--
-- No backfill: existing students were never asked, so their consent
-- stays NULL (unknown), never fabricated as opt-in. After applying,
-- dual-write from signup/profile and backfill email_consent_at from
-- auth metadata where a choice was recorded.

ALTER TABLE public.student_profiles
  ADD COLUMN IF NOT EXISTS email_opt_in_new_scholarships boolean,
  ADD COLUMN IF NOT EXISTS email_consent_at timestamptz;

COMMENT ON COLUMN public.student_profiles.email_opt_in_new_scholarships IS
  'Explicit opt-in to emails about new scholarship postings. NULL = never asked.';
COMMENT ON COLUMN public.student_profiles.email_consent_at IS
  'When the student last recorded their email consent choice.';
