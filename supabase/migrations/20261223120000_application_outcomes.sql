-- Won-dollar outcome capture for the pilot numbers.
--
-- Mark-applied (student_applications) records that a student applied, but
-- nothing recorded whether they won. Without that, the pilot pitch line
-- ("students applied for $X and won $Y") has no $Y.
--
-- One row per student + scholarship, reported by the student from the
-- Applied tab after the deadline passes. award_amount_snapshot is the
-- amount the student confirms they won (prefilled from the scholarship's
-- listed award, editable because real awards differ); it is only set for
-- outcome = 'won'. Dollars applied are still derived from
-- student_applications joined to scholarships.
--
-- Apply in the SQL editor before/with merging the PR, same as the
-- founding-invites and Pro migrations. Not `supabase db push`.

begin;

create table public.application_outcomes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scholarship_id uuid not null references public.scholarships(id) on delete cascade,
  outcome text not null check (outcome in ('won', 'lost', 'waitlisted', 'no_response')),
  award_amount_snapshot numeric check (award_amount_snapshot is null or award_amount_snapshot >= 0),
  reported_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, scholarship_id),
  constraint won_amount_matches_outcome
    check ((outcome = 'won') = (award_amount_snapshot is not null))
);

create index application_outcomes_user_id_idx on public.application_outcomes (user_id);
create index application_outcomes_scholarship_id_idx on public.application_outcomes (scholarship_id);

alter table public.application_outcomes enable row level security;
revoke all on table public.application_outcomes from public, anon;
grant select, insert, update, delete on table public.application_outcomes to authenticated;
grant all on table public.application_outcomes to service_role;

-- Students manage only their own outcomes. No public/anon access: the
-- pilot panel reads anonymous totals through the admin policy below.
create policy "Users can view own application outcomes"
  on public.application_outcomes for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users can report own application outcomes"
  on public.application_outcomes for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Users can update own application outcomes"
  on public.application_outcomes for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Users can delete own application outcomes"
  on public.application_outcomes for delete to authenticated
  using ((select auth.uid()) = user_id);
create policy "Admins can view all application outcomes"
  on public.application_outcomes for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));

commit;
