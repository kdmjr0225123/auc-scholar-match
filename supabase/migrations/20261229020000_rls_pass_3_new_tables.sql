-- RLS performance pass, part 3 (board: "RLS performance pass").
--
-- Tables added since part 2 (Pro tier, application outcomes, scholarship
-- resume reviews, resume-review delete) brought back the same lint warnings
-- that parts 1 and 2 cleared. Supabase performance advisor on 2026-12-28,
-- outside the route.* schema:
--
--   auth_rls_initplan (1)
--     resume_reviews "Users can delete own resume reviews" calls auth.uid()
--     once per row. Fix: wrap it in (select auth.uid()).
--
--   multiple_permissive_policies (6 tables, SELECT)
--     application_outcomes, essay_critiques, essay_drafts, essays,
--     pro_entitlements, scholarship_resume_reviews each have an "Admins can
--     view all ..." policy plus a "Users can view own ..." policy. Postgres
--     evaluates both on every read. Fix: one policy per table,
--       own row  OR  (admin role AND live admin session)
--     Permissive policies are OR'ed together, so this is the same rule.
--
--   unindexed_foreign_keys (3)
--     essay_critiques.previous_critique_id, essay_drafts.user_id,
--     scholarship_resume_reviews.previous_review_id. Fix: plain btree
--     indexes. The tables are tens of kB, so a non-concurrent build inside
--     this transaction locks them for milliseconds.
--
-- Role scope: most of the old policies were TO public (anon + authenticated).
-- For anon, auth.uid() is null, so `auth.uid() = user_id` is never true,
-- has_role(null, 'admin') is false and has_admin_session() is false. Anon saw
-- zero rows and still does with the new policies scoped to authenticated.
-- service_role bypasses RLS and is unaffected. Who can see what is unchanged.
--
-- Not touched: INSERT/UPDATE policies, and the "Users can ... own" policies
-- for other commands. Plain `drop policy` (no IF EXISTS) on purpose: if prod's
-- policy names differ from what the advisor reported, the migration stops
-- and changes nothing rather than leaving a table with a duplicate policy.
--
-- pro_entitlements and scholarship_resume_reviews policies were created in
-- prod outside the repo's migrations; the names below are read from
-- pg_policies on 2026-12-28.

begin;

-- 1. resume_reviews DELETE: per-row auth.uid() -> initplan.
drop policy "Users can delete own resume reviews" on public.resume_reviews;
create policy "Users can delete own resume reviews"
  on public.resume_reviews for delete to authenticated
  using ((select auth.uid()) = user_id);

-- 2. Merge admin + own SELECT policies.
drop policy "Admins can view all application outcomes" on public.application_outcomes;
drop policy "Users can view own application outcomes" on public.application_outcomes;
create policy "Users view own application outcomes; admins view all"
  on public.application_outcomes for select to authenticated
  using (
    (select auth.uid()) = user_id
    or ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()))
  );

drop policy "Admins can view all essay critiques" on public.essay_critiques;
drop policy "Users can view own essay critiques" on public.essay_critiques;
create policy "Users view own essay critiques; admins view all"
  on public.essay_critiques for select to authenticated
  using (
    (select auth.uid()) = user_id
    or ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()))
  );

drop policy "Admins can view all essay drafts" on public.essay_drafts;
drop policy "Users can view own essay drafts" on public.essay_drafts;
create policy "Users view own essay drafts; admins view all"
  on public.essay_drafts for select to authenticated
  using (
    (select auth.uid()) = user_id
    or ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()))
  );

drop policy "Admins can view all essays" on public.essays;
drop policy "Users can view own essays" on public.essays;
create policy "Users view own essays; admins view all"
  on public.essays for select to authenticated
  using (
    (select auth.uid()) = user_id
    or ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()))
  );

drop policy "Admins can view all pro entitlements" on public.pro_entitlements;
drop policy "Users can view own pro entitlement" on public.pro_entitlements;
create policy "Users view own pro entitlement; admins view all"
  on public.pro_entitlements for select to authenticated
  using (
    (select auth.uid()) = user_id
    or ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()))
  );

drop policy "Admins can view all scholarship resume reviews" on public.scholarship_resume_reviews;
drop policy "Users can view own scholarship resume reviews" on public.scholarship_resume_reviews;
create policy "Users view own scholarship resume reviews; admins view all"
  on public.scholarship_resume_reviews for select to authenticated
  using (
    (select auth.uid()) = user_id
    or ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()))
  );

-- 3. Cover the three unindexed foreign keys.
create index if not exists essay_critiques_previous_critique_id_idx
  on public.essay_critiques (previous_critique_id);
create index if not exists essay_drafts_user_id_idx
  on public.essay_drafts (user_id);
create index if not exists scholarship_resume_reviews_previous_review_id_idx
  on public.scholarship_resume_reviews (previous_review_id);

commit;
