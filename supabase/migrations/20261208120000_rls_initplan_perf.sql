-- RLS performance pass (board: "RLS performance pass").
--
-- 1) auth_rls_initplan (27 policies): wrap auth.uid(), has_role() and
--    has_admin_session() in (select ...) so Postgres evaluates them once per
--    query (an InitPlan) instead of once per row. None of these expressions
--    reference row columns, so who can see/write what is unchanged.
--    ALTER POLICY keeps each policy's name, command and roles; only the
--    expressions change.
-- 2) multiple_permissive_policies on scholarships SELECT: "Public can read
--    active scholarships" (TO public) duplicated "Anyone can view active
--    scholarships" (TO authenticated) for signed-in users. Scope the first to
--    anon; signed-in users are still covered by the second (active OR admin).
--
-- Not changed: admin-vs-own SELECT pairs on resume_reviews,
-- student_applications, student_profiles (still flagged by the linter, but
-- after (1) both policies are InitPlans, so the cost is negligible; merging
-- them is a separate, riskier change). route.* is out of scope (being moved
-- out of this project).

begin;

alter policy "Admins can view audit results" on public.audit_results using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins can view audit sessions" on public.audit_sessions using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins can delete eligibility rules" on public.eligibility_rules using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins can update eligibility rules" on public.eligibility_rules using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins can view pipeline logs" on public.pipeline_logs using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins can view pipeline runs" on public.pipeline_runs using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins can view all resume reviews" on public.resume_reviews using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins can delete scholarships" on public.scholarships using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins can update scholarships" on public.scholarships using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins can view all applications" on public.student_applications using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins can view all student profiles" on public.student_profiles using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins can view synthetic coverage results" on public.synthetic_coverage_results using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins can view synthetic coverage runs" on public.synthetic_coverage_runs using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins can view synthetic profiles" on public.synthetic_profiles using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins can insert eligibility rules" on public.eligibility_rules with check ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins can insert scholarships" on public.scholarships with check ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Admins with PIN session can manage staging" on public.scholarship_staging using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session())) with check ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
alter policy "Anyone can view active scholarships" on public.scholarships using ((is_active = true) or ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session())));
alter policy "Users can view own resume reviews" on public.resume_reviews using ((select auth.uid()) = user_id);
alter policy "Users can delete own applications" on public.student_applications using ((select auth.uid()) = user_id);
alter policy "Users can update own applications" on public.student_applications using ((select auth.uid()) = user_id);
alter policy "Users can view own applications" on public.student_applications using ((select auth.uid()) = user_id);
alter policy "Users can update own profile" on public.student_profiles using ((select auth.uid()) = user_id);
alter policy "Users can view own profile" on public.student_profiles using ((select auth.uid()) = user_id);
alter policy "Users can view own role" on public.user_roles using ((select auth.uid()) = user_id);
alter policy "Users can insert own applications" on public.student_applications with check ((select auth.uid()) = user_id);
alter policy "Users can insert own profile" on public.student_profiles with check ((select auth.uid()) = user_id);

-- (2) duplicate permissive SELECT on scholarships
alter policy "Public can read active scholarships" on public.scholarships to anon;

commit;
