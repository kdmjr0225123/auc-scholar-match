#!/usr/bin/env bash
# Equivalence check for migration 20261229020000_rls_pass_3_new_tables.sql.
# Spins up a throwaway local Postgres, builds a stand-in of the 7 affected
# tables with prod's pre-migration policies (read from pg_policies on
# 2026-12-28), records which rows every test user can SELECT and DELETE,
# applies the migration, and checks the visibility is identical.
# Usage: supabase/tests/rls_pass_3_check.sh [migration.sql]
# Needs initdb/pg_ctl/psql (PostgreSQL 15+) on PATH or in /usr/lib/postgresql/*/bin.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
MIG="${1:-$HERE/../migrations/20261229020000_rls_pass_3_new_tables.sql}"
PGBIN="$(dirname "$(command -v initdb 2>/dev/null || ls /usr/lib/postgresql/*/bin/initdb | tail -1)")"
WORK="$(mktemp -d)"; PORT=55439
cleanup() { "$PGBIN/pg_ctl" -D "$WORK/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
RUNAS=""; if [ "$(id -u)" = 0 ]; then chown -R postgres "$WORK"; RUNAS="runuser -u postgres --"; cp "$MIG" "$WORK/mig.sql"; chown postgres "$WORK/mig.sql"; MIG="$WORK/mig.sql"; fi
$RUNAS "$PGBIN/initdb" -D "$WORK/db" -U postgres >/dev/null
$RUNAS "$PGBIN/pg_ctl" -D "$WORK/db" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" start >/dev/null
PSQL="$RUNAS $PGBIN/psql -X -q -v ON_ERROR_STOP=1 -h $WORK -p $PORT -U postgres -d postgres"

$PSQL <<'SQL'
create role anon nologin; create role authenticated nologin;
create schema auth; grant usage on schema auth to anon, authenticated;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated;
create type public.app_role as enum ('admin','student');
create table public.user_roles (user_id uuid, role public.app_role);
create table public.admin_sessions (user_id uuid, expires_at timestamptz);
create function public.has_role(_user_id uuid, _role public.app_role) returns boolean
  language sql stable security definer set search_path to 'public' as
  $$ select exists (select 1 from public.user_roles where user_id = _user_id and role = _role) $$;
create function public.has_admin_session() returns boolean
  language sql stable security definer set search_path to 'pg_catalog','public' as
  $$ select exists (select 1 from public.admin_sessions s where s.user_id = auth.uid() and s.expires_at > now()) $$;
create function public.is_pro(u uuid) returns boolean language sql stable as $$ select true $$;

-- users: 1,2 students; 3 admin w/ live session; 4 admin w/ expired session; 5 student w/ live session (no role)
insert into auth.users select ('00000000-0000-0000-0000-00000000000'||i)::uuid from generate_series(1,5) i;
insert into public.user_roles values ('00000000-0000-0000-0000-000000000003','admin'),('00000000-0000-0000-0000-000000000004','admin'),
  ('00000000-0000-0000-0000-000000000001','student'),('00000000-0000-0000-0000-000000000002','student'),('00000000-0000-0000-0000-000000000005','student');
insert into public.admin_sessions values ('00000000-0000-0000-0000-000000000003', now()+interval '1 hour'),
  ('00000000-0000-0000-0000-000000000004', now()-interval '1 hour'),('00000000-0000-0000-0000-000000000005', now()+interval '1 hour');

create table public.scholarships (id uuid primary key default gen_random_uuid());
insert into public.scholarships default values;
create table public.resume_reviews (id serial primary key, user_id uuid references auth.users(id));
create table public.application_outcomes (id serial primary key, user_id uuid references auth.users(id), scholarship_id uuid references public.scholarships(id));
create table public.essays (id serial primary key, user_id uuid references auth.users(id));
create table public.essay_drafts (id serial primary key, essay_id int references public.essays(id) on delete cascade, user_id uuid references auth.users(id));
create table public.essay_critiques (id serial primary key, user_id uuid references auth.users(id), previous_critique_id int references public.essay_critiques(id));
create table public.pro_entitlements (user_id uuid primary key references auth.users(id));
create table public.scholarship_resume_reviews (id serial primary key, user_id uuid references auth.users(id), previous_review_id int references public.scholarship_resume_reviews(id));

do $$ declare t text; begin
  foreach t in array array['resume_reviews','application_outcomes','essays','essay_drafts','essay_critiques','pro_entitlements','scholarship_resume_reviews'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, delete on public.%I to anon, authenticated', t);
  end loop; end $$;
-- 2 rows per user per table (1 for pro_entitlements, PK), plus one orphan-null row
insert into public.resume_reviews (user_id) select id from auth.users, generate_series(1,2);
insert into public.application_outcomes (user_id, scholarship_id) select u.id, s.id from auth.users u, public.scholarships s, generate_series(1,2);
insert into public.essays (user_id) select id from auth.users, generate_series(1,2);
insert into public.essay_drafts (essay_id, user_id) select e.id, e.user_id from public.essays e;
insert into public.essay_critiques (user_id) select id from auth.users, generate_series(1,2);
insert into public.pro_entitlements select id from auth.users;
insert into public.scholarship_resume_reviews (user_id) select id from auth.users, generate_series(1,2);
insert into public.resume_reviews (user_id) values (null);
insert into public.essays (user_id) values (null);

-- prod's pre-migration policies (pg_policies, 2026-12-28)
create policy "Users view own resume reviews; admins view all" on public.resume_reviews for select to authenticated
  using (((select auth.uid()) = user_id) or ((select has_role((select auth.uid()), 'admin'::app_role)) and (select has_admin_session())));
create policy "Users can delete own resume reviews" on public.resume_reviews for delete to public using (auth.uid() = user_id);
create policy "Admins can view all application outcomes" on public.application_outcomes for select to authenticated
  using ((select has_role((select auth.uid()), 'admin'::app_role)) and (select has_admin_session()));
create policy "Users can view own application outcomes" on public.application_outcomes for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users can delete own application outcomes" on public.application_outcomes for delete to authenticated using ((select auth.uid()) = user_id);
create policy "Admins can view all essay critiques" on public.essay_critiques for select to public
  using ((select has_role((select auth.uid()), 'admin'::app_role)) and (select has_admin_session()));
create policy "Users can view own essay critiques" on public.essay_critiques for select to public using ((select auth.uid()) = user_id);
create policy "Admins can view all essay drafts" on public.essay_drafts for select to public
  using ((select has_role((select auth.uid()), 'admin'::app_role)) and (select has_admin_session()));
create policy "Users can view own essay drafts" on public.essay_drafts for select to public using ((select auth.uid()) = user_id);
create policy "Admins can view all essays" on public.essays for select to public
  using ((select has_role((select auth.uid()), 'admin'::app_role)) and (select has_admin_session()));
create policy "Users can view own essays" on public.essays for select to public using ((select auth.uid()) = user_id);
create policy "Users can delete own essays" on public.essays for delete to public using ((select auth.uid()) = user_id);
create policy "Admins can view all pro entitlements" on public.pro_entitlements for select to public
  using ((select has_role((select auth.uid()), 'admin'::app_role)) and (select has_admin_session()));
create policy "Users can view own pro entitlement" on public.pro_entitlements for select to public using ((select auth.uid()) = user_id);
create policy "Admins can view all scholarship resume reviews" on public.scholarship_resume_reviews for select to public
  using ((select has_role((select auth.uid()), 'admin'::app_role)) and (select has_admin_session()));
create policy "Users can view own scholarship resume reviews" on public.scholarship_resume_reviews for select to public using ((select auth.uid()) = user_id);

create table public.snap (phase text, who text, tbl text, cmd text, ids text);

-- record visible rows for every (role, user, table); DELETE is measured inside a rolled-back subtransaction
create function public.snapshot(p text) returns void language plpgsql as $$
declare r record; t text; ids text; begin
  for r in select * from (values ('anon','anon',''),('authenticated','u1','00000000-0000-0000-0000-000000000001'),
      ('authenticated','u2','00000000-0000-0000-0000-000000000002'),('authenticated','admin_live','00000000-0000-0000-0000-000000000003'),
      ('authenticated','admin_expired','00000000-0000-0000-0000-000000000004'),('authenticated','student_w_session','00000000-0000-0000-0000-000000000005'),
      ('authenticated','no_sub','')) v(role, who, sub) loop
    foreach t in array array['resume_reviews','application_outcomes','essays','essay_drafts','essay_critiques','pro_entitlements','scholarship_resume_reviews'] loop
      perform set_config('request.jwt.claim.sub', r.sub, true);
      execute format('set local role %I', r.role);
      execute format('select coalesce(string_agg(x::text, %L order by x::text), %L) from (select %s as x from public.%I) q',
        ',', '-', case when t='pro_entitlements' then 'user_id' else 'id' end, t) into ids;
      reset role;
      insert into public.snap values (p, r.who, t, 'select', ids);
      begin
        perform set_config('request.jwt.claim.sub', r.sub, true);
        execute format('set local role %I', r.role);
        execute format('with d as (delete from public.%I returning %s as x) select coalesce(string_agg(x::text, %L order by x::text), %L) from d',
          t, case when t='pro_entitlements' then 'user_id' else 'id' end, ',', '-') into ids;
        raise exception 'rollback_delete';
      exception when others then
        if sqlerrm <> 'rollback_delete' then ids := 'ERR:' || sqlerrm; end if;
      end;
      reset role;
      insert into public.snap values (p, r.who, t, 'delete', ids);
    end loop;
  end loop;
end $$;
SQL
$PSQL -c "select public.snapshot('before')" >/dev/null
$PSQL -f "$MIG"
$PSQL -c "select public.snapshot('after')" >/dev/null
echo "--- before vs after (rows = differences) ---"
DIFF=$($PSQL -tA -c "
  (select who,tbl,cmd,ids from public.snap where phase='before' except select who,tbl,cmd,ids from public.snap where phase='after')
  union all
  (select who,tbl,cmd,ids from public.snap where phase='after' except select who,tbl,cmd,ids from public.snap where phase='before')")
N=$($PSQL -tA -c "select count(*) from public.snap where phase='before'")
echo "snapshots per phase: $N"
$PSQL -tA -c "select who||' '||tbl||' '||cmd||': '||ids from public.snap where phase='after' and who in ('anon','u1','admin_live') and tbl in ('essays','resume_reviews') order by 1"
POL=$($PSQL -tA -c "select count(*) from pg_policies where schemaname='public' and cmd='SELECT' and tablename in ('application_outcomes','essay_critiques','essay_drafts','essays','pro_entitlements','scholarship_resume_reviews') group by tablename having count(*)>1" | wc -l)
IDX=$($PSQL -tA -c "select count(*) from pg_indexes where indexname in ('essay_critiques_previous_critique_id_idx','essay_drafts_user_id_idx','scholarship_resume_reviews_previous_review_id_idx')")
INIT=$($PSQL -tA -c "select count(*) from pg_policies where schemaname='public' and (qual ~ 'auth\.uid\(\)' and qual !~ 'SELECT auth\.uid\(\)')")
echo "tables with >1 SELECT policy: $POL; new FK indexes: $IDX/3; bare auth.uid() quals: $INIT"
if [ -n "$DIFF" ]; then echo "FAIL: visibility changed:"; echo "$DIFF"; exit 1; fi
if [ "$POL" != 0 ] || [ "$IDX" != 3 ] || [ "$INIT" != 0 ]; then echo "FAIL: lint targets not met"; exit 1; fi
echo "PASS: every user sees and can delete exactly the same rows before and after"
