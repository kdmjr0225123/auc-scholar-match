-- RLS performance pass, part 2 (board: "RLS performance pass").
--
-- Supabase lint multiple_permissive_policies flags 3 tables where signed-in
-- users hit two permissive SELECT policies (each evaluated per query):
--   resume_reviews       "Admins can view all resume reviews" + "Users can view own resume reviews"
--   student_applications "Admins can view all applications"   + "Users can view own applications"
--   student_profiles     "Admins can view all student profiles" + "Users can view own profile"
--
-- Replace each pair with ONE policy for `authenticated`:
--   own row  OR  (admin role AND live admin session)
-- Permissive policies are OR'ed together, so this is the same rule.
--
-- Role scope: the two "own" policies on resume_reviews and student_applications
-- were TO public (anon + authenticated). For anon, auth.uid() is null, so
-- `auth.uid() = user_id` is never true and anon saw no rows. Scoping the merged
-- policy to authenticated keeps anon at zero rows. Who can see what is unchanged.
--
-- INSERT/UPDATE/DELETE policies are not touched.

begin;

drop policy "Admins can view all resume reviews" on public.resume_reviews;
drop policy "Users can view own resume reviews" on public.resume_reviews;
create policy "Users view own resume reviews; admins view all"
  on public.resume_reviews for select to authenticated
  using (
    (select auth.uid()) = user_id
    or ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()))
  );

drop policy "Admins can view all applications" on public.student_applications;
drop policy "Users can view own applications" on public.student_applications;
create policy "Users view own applications; admins view all"
  on public.student_applications for select to authenticated
  using (
    (select auth.uid()) = user_id
    or ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()))
  );

drop policy "Admins can view all student profiles" on public.student_profiles;
drop policy "Users can view own profile" on public.student_profiles;
create policy "Users view own profile; admins view all"
  on public.student_profiles for select to authenticated
  using (
    (select auth.uid()) = user_id
    or ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()))
  );

commit;
