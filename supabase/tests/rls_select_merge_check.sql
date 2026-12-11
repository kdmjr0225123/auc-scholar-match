-- Equivalence check for 20261210120000_rls_merge_admin_own_select.sql.
-- Runs against a THROWAWAY local Postgres (see supabase/tests/run-rls-check.sh),
-- never prod. Builds a minimal stand-in for the Supabase pieces the policies
-- use (anon/authenticated roles, auth.uid(), has_role, has_admin_session), sets
-- up the BEFORE policies exactly as they are in prod (2026-12-10), records what
-- each persona can SELECT, applies the migration, and asserts nothing changed.
\set ON_ERROR_STOP on
create role anon nologin; create role authenticated nologin;
create schema auth;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create type public.app_role as enum ('admin', 'user');
create table public.user_roles (user_id uuid, role public.app_role);
create table public.admin_sessions (user_id uuid, expires_at timestamptz);
create function public.has_role(_user_id uuid, _role public.app_role) returns boolean
  language sql stable security definer set search_path = public as
  $$ select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;
create function public.has_admin_session() returns boolean
  language sql stable security definer set search_path = pg_catalog, public as
  $$ select exists (select 1 from public.admin_sessions s where s.user_id = auth.uid() and s.expires_at > now()) $$;

create table public.resume_reviews (id int, user_id uuid);
create table public.student_applications (id int, user_id uuid);
create table public.student_profiles (id int, user_id uuid);
alter table public.resume_reviews enable row level security;
alter table public.student_applications enable row level security;
alter table public.student_profiles enable row level security;
grant usage on schema public, auth to anon, authenticated;
grant select on public.resume_reviews, public.student_applications, public.student_profiles to anon, authenticated;

-- BEFORE: prod policies as of 2026-12-10 (from pg_policies)
create policy "Admins can view all resume reviews" on public.resume_reviews for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
create policy "Users can view own resume reviews" on public.resume_reviews for select to public
  using ((select auth.uid()) = user_id);
create policy "Admins can view all applications" on public.student_applications for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
create policy "Users can view own applications" on public.student_applications for select to public
  using ((select auth.uid()) = user_id);
create policy "Admins can view all student profiles" on public.student_profiles for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
create policy "Users can view own profile" on public.student_profiles for select to authenticated
  using ((select auth.uid()) = user_id);

-- Personas
--  a1 student A, b2 student B, ad admin w/ live session, ae admin w/ expired session,
--  sn has a session row but no admin role, an anon
insert into public.user_roles values ('00000000-0000-0000-0000-0000000000ad','admin'),('00000000-0000-0000-0000-0000000000ae','admin');
insert into public.admin_sessions values ('00000000-0000-0000-0000-0000000000ad', now() + interval '1 hour'),
  ('00000000-0000-0000-0000-0000000000ae', now() - interval '1 hour'),
  ('00000000-0000-0000-0000-00000000005e', now() + interval '1 hour');
insert into public.resume_reviews values (1,'00000000-0000-0000-0000-0000000000a1'),(2,'00000000-0000-0000-0000-0000000000b2'),(3,'00000000-0000-0000-0000-0000000000ad'),(4,null);
insert into public.student_applications select * from public.resume_reviews;
insert into public.student_profiles select * from public.resume_reviews;

create table public.snap (phase text, persona text, tbl text, ids int[]);
grant insert on public.snap to anon, authenticated;

create function public.capture(_phase text) returns void language plpgsql as $$
declare p record; t text; r int[];
begin
  for p in select * from (values
      ('anon','anon',''),
      ('a1','authenticated','00000000-0000-0000-0000-0000000000a1'),
      ('b2','authenticated','00000000-0000-0000-0000-0000000000b2'),
      ('admin','authenticated','00000000-0000-0000-0000-0000000000ad'),
      ('admin_expired','authenticated','00000000-0000-0000-0000-0000000000ae'),
      ('session_no_role','authenticated','00000000-0000-0000-0000-00000000005e')) v(persona, role, sub)
  loop
    foreach t in array array['resume_reviews','student_applications','student_profiles'] loop
      perform set_config('request.jwt.claim.sub', p.sub, true);
      execute format('set local role %I', p.role);
      execute format('select coalesce(array_agg(id order by id), ''{}'') from public.%I', t) into r;
      reset role;
      insert into public.snap values (_phase, p.persona, t, r);
    end loop;
  end loop;
end $$;

select public.capture('before');
\i supabase/migrations/20261210120000_rls_merge_admin_own_select.sql
select public.capture('after');

\echo '--- visibility (before = after expected) ---'
select b.tbl, b.persona, b.ids as before, a.ids as after
  from public.snap b join public.snap a using (persona, tbl)
 where b.phase = 'before' and a.phase = 'after' order by 1, 2;

do $$
declare n int; m int;
begin
  select count(*) into n from public.snap b join public.snap a using (persona, tbl)
   where b.phase='before' and a.phase='after' and b.ids is distinct from a.ids;
  if n > 0 then raise exception 'FAIL: % persona/table visibility changes', n; end if;
  select count(*) into m from pg_policies where schemaname='public'
    and tablename in ('resume_reviews','student_applications','student_profiles') and cmd='SELECT';
  if m <> 3 then raise exception 'FAIL: expected 3 SELECT policies, found %', m; end if;
  -- sanity: the check is not vacuous
  if not exists (select 1 from public.snap where phase='after' and persona='admin' and array_length(ids,1)=4)
    then raise exception 'FAIL: admin should see all 4 rows'; end if;
  if exists (select 1 from public.snap where persona in ('anon','admin_expired','session_no_role') and cardinality(ids) > 0)
    then raise exception 'FAIL: anon/session-without-role saw rows'; end if;
  raise notice 'PASS: 18 persona/table pairs unchanged; 1 SELECT policy per table';
end $$;
