-- Let a student keep reading a scholarship they marked as applied after the
-- listing is taken down.
--
-- Closed listings are deactivated the morning after their deadline, and
-- students could only read active ones. So the application vanished from the
-- Applied tab, and the "How did this one go?" question, which shows only after
-- the deadline, could never be answered.
--
-- One policy, not a second permissive one (see 20261210120000). Adds only rows
-- the student already has an application for. Matching still filters on
-- is_active, so closed listings never come back as matches. Signed-out access
-- is unchanged.

begin;

drop policy "Anyone can view active scholarships" on public.scholarships;
create policy "Students view active or applied scholarships; admins view all"
  on public.scholarships for select to authenticated
  using (
    is_active = true
    or exists (
      select 1 from public.student_applications a
      where a.scholarship_id = scholarships.id
        and a.user_id = (select auth.uid())
    )
    or ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()))
  );

commit;
