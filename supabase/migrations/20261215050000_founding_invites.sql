-- Founding Circle invites: one prepared, single-use link per person.
--
-- An invite is NOT an account. It holds the few details a person's org lead
-- gave us (first name, school, major, class) so their page is ready when they
-- open it. The account is created by them, with their own email and password,
-- and they confirm or correct every detail, including their real GPA.
--
-- Nothing here is readable by the public. The invite page goes through two
-- functions: get_founding_invite (anyone holding the link) and
-- claim_founding_invite (the signed-in person claiming it).

begin;

create table public.founding_invites (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default replace(gen_random_uuid()::text, '-', ''),
  member_number integer not null unique check (member_number between 1 and 25),
  org text not null check (length(btrim(org)) between 1 and 80),
  first_name text not null check (length(btrim(first_name)) between 1 and 60),
  school public.school not null,
  major text,
  graduation_year integer check (graduation_year between 2026 and 2035),
  expires_at timestamptz not null default now() + interval '45 days',
  opened_at timestamptz,
  claimed_at timestamptz,
  claimed_by uuid unique references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.founding_invites enable row level security;
revoke all on table public.founding_invites from public, anon, authenticated;
grant select, insert, delete on table public.founding_invites to authenticated;
grant all on table public.founding_invites to service_role;

create policy "Admins can view founding invites" on public.founding_invites
  for select to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session()));
create policy "Admins can create founding invites" on public.founding_invites
  for insert to authenticated
  with check ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session())
    and claimed_by is null and claimed_at is null);
-- A claimed invite is a membership record, so only unclaimed ones can be removed.
create policy "Admins can delete unclaimed founding invites" on public.founding_invites
  for delete to authenticated
  using ((select public.has_role((select auth.uid()), 'admin'::public.app_role)) and (select public.has_admin_session())
    and claimed_at is null);

-- What the holder of a link sees. Returns only a status for anything that
-- isn't a live invite. Scholarships carry just what the matcher needs.
create function public.get_founding_invite(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  inv public.founding_invites%rowtype;
begin
  if p_code is null or p_code !~ '^[0-9a-f]{32}$' then
    return jsonb_build_object('status', 'not_found');
  end if;
  select * into inv from public.founding_invites where code = p_code;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if inv.claimed_at is not null then return jsonb_build_object('status', 'claimed'); end if;
  if inv.expires_at <= now() then return jsonb_build_object('status', 'expired'); end if;

  update public.founding_invites set opened_at = coalesce(opened_at, now()) where id = inv.id;

  return jsonb_build_object(
    'status', 'open',
    'member_number', inv.member_number,
    'org', inv.org,
    'first_name', inv.first_name,
    'school', inv.school,
    'major', inv.major,
    'graduation_year', inv.graduation_year,
    'scholarships', coalesce((
      select jsonb_agg(jsonb_build_object(
        'award_amount', s.award_amount,
        'min_gpa', s.min_gpa,
        'allowed_class_years', s.allowed_class_years,
        'rules', (
          select to_jsonb(r) from public.eligibility_rules r
          where r.scholarship_id = s.id limit 1
        )
      ))
      from public.scholarships s
      where s.is_active and (s.deadline is null or s.deadline::date >= current_date)
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.get_founding_invite(text) from public;
grant execute on function public.get_founding_invite(text) to anon, authenticated, service_role;

-- Claims the invite and saves the profile together: both happen or neither does.
create function public.claim_founding_invite(
  p_code text, p_first_name text, p_last_name text, p_school public.school,
  p_major text, p_graduation_year integer, p_gpa numeric
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  uid uuid := auth.uid();
  num integer;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  if length(btrim(coalesce(p_first_name, ''))) = 0 or length(btrim(coalesce(p_last_name, ''))) = 0
     or length(btrim(coalesce(p_major, ''))) = 0 or p_school is null or p_graduation_year is null then
    raise exception 'Fill in every field';
  end if;
  if p_gpa is null or p_gpa < 0 or p_gpa > 4 then raise exception 'GPA must be between 0 and 4'; end if;

  update public.founding_invites
     set claimed_at = now(), claimed_by = uid
   where code = p_code and claimed_at is null and expires_at > now()
  returning member_number into num;
  if num is null then raise exception 'This invite has been used or has expired'; end if;

  update public.student_profiles
     set first_name = btrim(p_first_name), last_name = btrim(p_last_name), school = p_school,
         major = p_major, graduation_year = p_graduation_year, gpa = p_gpa
   where user_id = uid;
  if not found then
    insert into public.student_profiles (user_id, first_name, last_name, email, school, major, graduation_year, gpa)
    values (uid, btrim(p_first_name), btrim(p_last_name),
            (select email from auth.users where id = uid), p_school, p_major, p_graduation_year, p_gpa);
  end if;
  return num;
end;
$$;
revoke all on function public.claim_founding_invite(text, text, text, public.school, text, integer, numeric) from public, anon;
grant execute on function public.claim_founding_invite(text, text, text, public.school, text, integer, numeric) to authenticated;

-- The signed-in student's own member number, for the dashboard badge.
create function public.my_founding_number()
returns integer
language sql stable security definer
set search_path = pg_catalog, public
as $$ select member_number from public.founding_invites where claimed_by = auth.uid() $$;
revoke all on function public.my_founding_number() from public, anon;
grant execute on function public.my_founding_number() to authenticated;

commit;
