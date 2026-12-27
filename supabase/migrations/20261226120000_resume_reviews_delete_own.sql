-- NEEDS-KJ: do not apply automatically. Legal audit 2026-12-26, GAP #6.
-- resume_reviews has select-only RLS, so students cannot delete their own
-- stored review text from the app. This adds an own-row delete policy.
-- Writes still happen only from the resume-review edge function (service
-- role); no insert/update policy is added for students.
create policy "Users can delete own resume reviews"
  on public.resume_reviews for delete
  using (auth.uid() = user_id);
