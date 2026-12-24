-- Guardrail hardening: stories RLS requires Pro for writes, server-side
-- draft word_count, and a per-user daily AI (Groq) quota.
-- Apply manually / in the approval batch; the edge-function quota wiring
-- fails open until consume_ai_quota exists, so deploy order is safe either
-- way, but the quota only enforces once this migration is applied.

begin;

-- ---------------------------------------------------------------------------
-- Stories / story-links: writes require active Pro. Reads and deletes stay
-- own-row so an expired-Pro student can still see and delete their data.
-- ---------------------------------------------------------------------------
drop policy "Users manage own stories" on public.student_stories;
create policy "Users can view own stories" on public.student_stories
  for select using ((select auth.uid()) = user_id);
create policy "Pro users can create own stories" on public.student_stories
  for insert with check ((select auth.uid()) = user_id
    and (select public.is_pro((select auth.uid()))));
create policy "Pro users can update own stories" on public.student_stories
  for update using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
    and (select public.is_pro((select auth.uid()))));
create policy "Users can delete own stories" on public.student_stories
  for delete using ((select auth.uid()) = user_id);

drop policy "Users manage own essay story links" on public.essay_story_links;
create policy "Users can view own essay story links" on public.essay_story_links
  for select using ((select auth.uid()) = user_id);
create policy "Pro users can create own essay story links" on public.essay_story_links
  for insert with check (
    (select auth.uid()) = user_id
    and (select public.is_pro((select auth.uid())))
    and exists (select 1 from public.essays e
                where e.id = essay_id and e.user_id = (select auth.uid()))
    and exists (select 1 from public.student_stories s
                where s.id = story_id and s.user_id = (select auth.uid())));
create policy "Users can delete own essay story links" on public.essay_story_links
  for delete using ((select auth.uid()) = user_id);
-- No update policy: links are create/delete only, as today in practice.

-- ---------------------------------------------------------------------------
-- Server-side draft word_count: the client-supplied value can be lied to,
-- and word-limit logic depends on it.
-- ---------------------------------------------------------------------------
create or replace function public.set_draft_word_count()
returns trigger language plpgsql set search_path = '' as $$
begin
  if trim(new.body) = '' then
    new.word_count := 0;
  else
    new.word_count := coalesce(array_length(
      regexp_split_to_array(trim(new.body), '\s+'), 1), 0);
  end if;
  return new;
end $$;
drop trigger if exists essay_drafts_word_count on public.essay_drafts;
create trigger essay_drafts_word_count
  before insert on public.essay_drafts
  for each row execute function public.set_draft_word_count();

-- ---------------------------------------------------------------------------
-- Per-user daily AI quota (Groq spend control). Service-role only: no RLS
-- policies, students never read or write this directly. No content stored,
-- only (user, feature, timestamp).
-- ---------------------------------------------------------------------------
create table if not exists public.ai_usage_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  feature text not null check (feature in
    ('essay_critique','resume_strengthen','resume_review')),
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_events_user_feature_created_idx
  on public.ai_usage_events (user_id, feature, created_at desc);
alter table public.ai_usage_events enable row level security;

create or replace function public.consume_ai_quota(
  _user_id uuid, _feature text, _daily_limit int)
returns boolean language plpgsql security definer set search_path = '' as $$
declare used int;
begin
  perform pg_advisory_xact_lock(hashtext(_user_id::text || _feature));
  select count(*) into used from public.ai_usage_events
   where user_id = _user_id and feature = _feature
     and created_at >= date_trunc('day', now() at time zone 'utc');
  if used >= _daily_limit then return false; end if;
  insert into public.ai_usage_events (user_id, feature) values (_user_id, _feature);
  return true;
end $$;
revoke execute on function public.consume_ai_quota(uuid, text, int)
  from public, anon, authenticated;
grant execute on function public.consume_ai_quota(uuid, text, int)
  to service_role;

commit;
