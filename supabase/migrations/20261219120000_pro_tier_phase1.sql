-- Elevaid Pro, Phase 1 (design doc: "Elevaid Pro tier design", Dec 19 2026).
--
-- Free finds the money; Pro helps students win it. Phase 1 ships two
-- coaching features, and neither writes for the student:
--   1. Resume strengthening against ONE specific scholarship
--   2. Essay critique (scores, margin notes, questions; never a rewrite)
--
-- Tables:
--   pro_entitlements           who has Pro and why (pilot, school sponsor, paid)
--   essays                     one per scholarship essay prompt a student works on
--   essay_drafts               append-only "your words" history; students insert,
--                              nobody updates or deletes a single draft
--   essay_critiques            AI critique of one draft (service role writes)
--   student_stories            reusable personal stories
--   essay_story_links          which stories an essay uses (overuse check per provider)
--   scholarship_resume_reviews resume checked against one scholarship's criteria
--
-- Writes to critique/review tables happen only from edge functions using the
-- service role. Pro access is checked in those functions AND in RLS on the
-- student-writable tables, so a non-Pro account can't fill the tables by
-- calling PostgREST directly.
--
-- School-side access (aggregate dashboard, opt-in individual records) is
-- NOT in this migration; it comes after the pilot per the design doc.

begin;

-- ---------------------------------------------------------------------------
-- Entitlements
-- ---------------------------------------------------------------------------
create table if not exists public.pro_entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  source text not null check (source in ('pilot', 'school_sponsor', 'paid')),
  sponsor_school public.school,
  granted_at timestamptz not null default now(),
  expires_at timestamptz,
  note text,
  constraint sponsor_school_matches_source
    check ((source = 'school_sponsor') = (sponsor_school is not null))
);

alter table public.pro_entitlements enable row level security;

create policy "Users can view own pro entitlement"
  on public.pro_entitlements for select
  using ((select auth.uid()) = user_id);

create policy "Admins can view all pro entitlements"
  on public.pro_entitlements for select
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));

-- No insert/update/delete policies: grants are made by the service role
-- (SQL editor during the pilot, an admin console action later).

create or replace function public.is_pro(_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.pro_entitlements e
    where e.user_id = _user_id
      and (e.expires_at is null or e.expires_at > now())
  );
$$;

revoke execute on function public.is_pro(uuid) from public, anon;
grant execute on function public.is_pro(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Essays and the "your words" history
-- ---------------------------------------------------------------------------
create table if not exists public.essays (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scholarship_id uuid references public.scholarships(id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  prompt text not null check (char_length(prompt) between 1 and 4000),
  word_limit integer check (word_limit is null or word_limit between 25 and 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists essays_user_id_updated_at_idx on public.essays (user_id, updated_at desc);
create index if not exists essays_scholarship_id_idx on public.essays (scholarship_id);

alter table public.essays enable row level security;

create policy "Users can view own essays"
  on public.essays for select
  using ((select auth.uid()) = user_id);

create policy "Pro users can create own essays"
  on public.essays for insert
  with check ((select auth.uid()) = user_id and (select public.is_pro((select auth.uid()))));

create policy "Users can update own essays"
  on public.essays for update
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete own essays"
  on public.essays for delete
  using ((select auth.uid()) = user_id);

create policy "Admins can view all essays"
  on public.essays for select
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));

create table if not exists public.essay_drafts (
  id uuid primary key default gen_random_uuid(),
  essay_id uuid not null references public.essays(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  version integer not null check (version >= 1),
  kind text not null default 'draft' check (kind in ('outline', 'draft')),
  body text not null check (char_length(body) between 1 and 30000),
  word_count integer not null check (word_count >= 0),
  created_at timestamptz not null default now(),
  unique (essay_id, version)
);

create index if not exists essay_drafts_essay_id_version_idx on public.essay_drafts (essay_id, version desc);

alter table public.essay_drafts enable row level security;

create policy "Users can view own essay drafts"
  on public.essay_drafts for select
  using ((select auth.uid()) = user_id);

-- Insert only, and only into an essay the student owns. There are
-- deliberately no update or delete policies: a saved draft can't be edited
-- after the fact, which is what makes the history trustworthy to a school.
create policy "Pro users can add drafts to own essays"
  on public.essay_drafts for insert
  with check (
    (select auth.uid()) = user_id
    and (select public.is_pro((select auth.uid())))
    and exists (select 1 from public.essays e where e.id = essay_id and e.user_id = (select auth.uid()))
  );

create policy "Admins can view all essay drafts"
  on public.essay_drafts for select
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));

create table if not exists public.essay_critiques (
  id uuid primary key default gen_random_uuid(),
  essay_id uuid not null references public.essays(id) on delete cascade,
  draft_id uuid not null references public.essay_drafts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  previous_critique_id uuid references public.essay_critiques(id) on delete set null,
  scores jsonb not null default '{}'::jsonb,
  overall_score integer not null check (overall_score between 0 and 100),
  notes jsonb not null default '[]'::jsonb,
  questions jsonb not null default '[]'::jsonb,
  summary text,
  comparison jsonb,
  guardrail jsonb not null default '{}'::jsonb,
  model text not null,
  rubric_version text not null,
  created_at timestamptz not null default now()
);

create index if not exists essay_critiques_essay_id_created_at_idx on public.essay_critiques (essay_id, created_at desc);
create index if not exists essay_critiques_draft_id_idx on public.essay_critiques (draft_id);
create index if not exists essay_critiques_user_id_idx on public.essay_critiques (user_id);

alter table public.essay_critiques enable row level security;

create policy "Users can view own essay critiques"
  on public.essay_critiques for select
  using ((select auth.uid()) = user_id);

create policy "Admins can view all essay critiques"
  on public.essay_critiques for select
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));

-- ---------------------------------------------------------------------------
-- Reusable stories
-- ---------------------------------------------------------------------------
create table if not exists public.student_stories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  summary text not null default '' check (char_length(summary) <= 1500),
  created_at timestamptz not null default now()
);

create index if not exists student_stories_user_id_idx on public.student_stories (user_id);

alter table public.student_stories enable row level security;

create policy "Users manage own stories"
  on public.student_stories for all
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create table if not exists public.essay_story_links (
  essay_id uuid not null references public.essays(id) on delete cascade,
  story_id uuid not null references public.student_stories(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (essay_id, story_id)
);

create index if not exists essay_story_links_story_id_idx on public.essay_story_links (story_id);
create index if not exists essay_story_links_user_id_idx on public.essay_story_links (user_id);

alter table public.essay_story_links enable row level security;

create policy "Users manage own essay story links"
  on public.essay_story_links for all
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.essays e where e.id = essay_id and e.user_id = (select auth.uid()))
    and exists (select 1 from public.student_stories s where s.id = story_id and s.user_id = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- Resume strengthening against one scholarship
-- ---------------------------------------------------------------------------
create table if not exists public.scholarship_resume_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scholarship_id uuid not null references public.scholarships(id) on delete cascade,
  previous_review_id uuid references public.scholarship_resume_reviews(id) on delete set null,
  resume_source text not null check (resume_source in ('profile_pdf', 'pasted')),
  resume_text text not null,
  fit_score integer not null check (fit_score between 0 and 100),
  criteria_map jsonb not null default '[]'::jsonb,
  flags jsonb not null default '[]'::jsonb,
  gpa_advice jsonb not null default '{}'::jsonb,
  improvement jsonb,
  guardrail jsonb not null default '{}'::jsonb,
  summary text,
  model text not null,
  rubric_version text not null,
  created_at timestamptz not null default now()
);

create index if not exists scholarship_resume_reviews_user_scholarship_idx
  on public.scholarship_resume_reviews (user_id, scholarship_id, created_at desc);
create index if not exists scholarship_resume_reviews_scholarship_id_idx
  on public.scholarship_resume_reviews (scholarship_id);

alter table public.scholarship_resume_reviews enable row level security;

create policy "Users can view own scholarship resume reviews"
  on public.scholarship_resume_reviews for select
  using ((select auth.uid()) = user_id);

create policy "Admins can view all scholarship resume reviews"
  on public.scholarship_resume_reviews for select
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));

-- Keep essays.updated_at honest so the hub can sort by recent work.
create or replace function public.touch_essay_on_draft()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.essays set updated_at = now() where id = new.essay_id;
  return new;
end;
$$;

revoke execute on function public.touch_essay_on_draft() from public, anon, authenticated;

drop trigger if exists essay_drafts_touch_essay on public.essay_drafts;
create trigger essay_drafts_touch_essay
  after insert on public.essay_drafts
  for each row execute function public.touch_essay_on_draft();

commit;
