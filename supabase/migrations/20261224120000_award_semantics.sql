-- Elevaid Week 1 credibility: award semantics + honest headline total.
-- Applied live 2026-12-23 via Supabase SQL Editor (8 chunks, verified headline $335,303/59/68). Committed 2026-12-25 for repo parity; idempotent guards where present. Target migration name:
-- supabase/migrations/20261224120000_award_semantics.sql
--
-- Design: unknown semantics are EXCLUDED from every public total until a
-- human/AI classification pass fills them in. Nothing visible changes on
-- apply except the preview RPC filters (institutional / grad-enrolled rows
-- stop matching) -- sequence classification of the top 20 rows by dollars
-- BEFORE switching the landing headline to headline_stats(), or the
-- headline will read near $0. See APPROVAL.md.
--
-- Rollback: drop function headline_stats(); drop function
-- award_per_year_value(scholarships); restore prior public_match_preview
-- from 20261223130000; drop the added columns; restore the old
-- enrollment_level check. No existing data is modified except
-- amount_max backfill (additive).

begin;

-- 1. Award semantics on scholarships -------------------------------------
alter table public.scholarships
  add column if not exists award_period text not null default 'unknown'
    check (award_period in ('one_time','per_year','per_semester','total_degree','unknown')),
  add column if not exists renewable boolean,
  add column if not exists renewable_years integer
    check (renewable_years is null or renewable_years between 1 and 8),
  add column if not exists amount_min numeric
    check (amount_min is null or amount_min >= 0),
  add column if not exists amount_max numeric
    check (amount_max is null or amount_max >= 0),
  add column if not exists recipient_type text not null default 'unknown'
    check (recipient_type in ('student','institutional','both','unknown')),
  add column if not exists service_obligation boolean not null default false,
  add column if not exists service_obligation_note text,
  add column if not exists award_classified_at timestamptz,
  add column if not exists award_classification_source text,
  add constraint scholarships_amount_range_ck
    check (amount_min is null or amount_max is null or amount_min <= amount_max);

comment on column public.scholarships.award_period is
  'What award_amount means. unknown = excluded from public totals.';
comment on column public.scholarships.recipient_type is
  'student | institutional | both | unknown. institutional never matches students; unknown excluded from public totals.';

-- Backfill (conservative, no guessing):
-- award_amount is kept as display/max for compatibility; amount_max mirrors
-- it. amount_min stays null (unknown floor) until classification. Period and
-- recipient stay 'unknown' for every existing row -- including the suspect
-- top rows (NACME Block Grant, DOE CSGF, DOD SMART) -- so they drop out of
-- public totals immediately once the headline switches, without asserting
-- facts we have not verified row by row.
update public.scholarships
   set amount_max = award_amount
 where amount_max is null and award_amount is not null;

-- 2. Extended enrollment levels ------------------------------------------
-- Current check (20261204050000): enrollment_level in ('undergrad','grad_bound').
-- Root cause of grad fellowships matching seniors: ingest maps the AI's
-- "graduate" to 'grad_bound'. New values let classification say the truth:
-- grad_enrolled / professional = applicant must already be in grad or
-- professional school -> hard-excluded from undergrad matching + preview.
do $$
declare c text;
begin
  select conname into c
    from pg_constraint
   where conrelid = 'public.eligibility_rules'::regclass
     and contype = 'c'
     and pg_get_constraintdef(oid) ilike '%enrollment_level%';
  if c is not null then
    execute format('alter table public.eligibility_rules drop constraint %I', c);
  end if;
end $$;

alter table public.eligibility_rules
  add constraint eligibility_rules_enrollment_level_ck
  check (enrollment_level in
    ('undergrad','grad_bound','grad_enrolled','professional'));

-- 3. Per-year normalization ----------------------------------------------
-- Conservative: ranges count at amount_min (the floor a student can count
-- on), never the max. Renewable per-year awards count once (per-year value),
-- not multiplied by years. Unknown period or unknown/institutional
-- recipient -> null -> excluded from sums.
create or replace function public.award_per_year_value(s public.scholarships)
returns numeric
language sql
immutable
as $$
  select case
    when s.recipient_type not in ('student','both') then null
    when s.award_period = 'per_year'     then coalesce(s.amount_min, s.award_amount)
    when s.award_period = 'per_semester' then coalesce(s.amount_min, s.award_amount) * 2
    when s.award_period = 'one_time'     then coalesce(s.amount_min, s.award_amount)
    when s.award_period = 'total_degree'
      then coalesce(s.amount_min, s.award_amount) / coalesce(s.renewable_years, 4)
    else null
  end;
$$;

-- 4. Headline stats RPC ---------------------------------------------------
-- The only number the landing page may quote: active, student-recipient,
-- undergrad-eligible (grad_bound seniors included; grad_enrolled /
-- professional excluded), classified rows, normalized to per-year value.
-- Returns classified count alongside so copy can say "across N verified
-- student awards" honestly while classification is incomplete.
create or replace function public.headline_stats()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'total_per_year', coalesce(sum(public.award_per_year_value(s)), 0),
    'classified_count', count(*) filter (where public.award_per_year_value(s) is not null),
    'active_count', count(*)
  )
  from public.scholarships s
  left join lateral (
    select enrollment_level from public.eligibility_rules
     where scholarship_id = s.id limit 1
  ) r on true
  where s.is_active
    and (s.deadline is null or s.deadline::date >= current_date)
    and coalesce(r.enrollment_level, 'undergrad')
        not in ('grad_enrolled','professional');
$$;

revoke all on function public.headline_stats() from public;
grant execute on function public.headline_stats()
  to anon, authenticated, service_role;

-- 5. Classification queue (admin convenience, RLS of base tables applies
--    via security_invoker) -------------------------------------------------
create or replace view public.award_classification_queue
with (security_invoker = true) as
select s.id, s.name, s.provider, s.award_amount, s.deadline,
       s.award_period, s.recipient_type, s.service_obligation,
       r.enrollment_level
  from public.scholarships s
  left join lateral (
    select enrollment_level from public.eligibility_rules
     where scholarship_id = s.id limit 1
  ) r on true
 where s.is_active
   and (s.award_period = 'unknown' or s.recipient_type = 'unknown')
 order by s.award_amount desc;

-- 6. public_match_preview: enrollment + recipient filters, normalized
--    total, deadline-first classified examples. Full replacement below;
--    family mapping unchanged from 20261223130000.
create or replace function public.public_match_preview(
  p_school text,
  p_major text,
  p_gpa_band text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_gpa numeric;
  v_gender text;
  v_families text[];
  v_result jsonb;
begin
  if p_school not in ('morehouse', 'spelman', 'clark_atlanta', 'morris_brown') then
    raise exception 'Unknown school';
  end if;
  if p_major is null or length(btrim(p_major)) not between 1 and 80 then
    raise exception 'Choose a major';
  end if;
  v_gpa := case p_gpa_band
    when 'under_2_5' then 0
    when '2_5_to_2_99' then 2.5
    when '3_0_to_3_49' then 3.0
    when '3_5_plus' then 3.5
    else null
  end;
  if v_gpa is null then
    raise exception 'Unknown GPA band';
  end if;

  v_gender := case p_school
    when 'morehouse' then 'male'
    when 'spelman' then 'female'
    else null
  end;

  v_families := case lower(btrim(p_major))
        when 'accounting' then array['business','accounting','finance','risk_management']
        when 'african american studies' then array['humanities']
        when 'anthropology' then array['social_science','anthropology']
        when 'art' then array['arts']
        when 'biology' then array['stem','biology','health','environmental','agriculture']
        when 'business administration' then array['business','risk_management']
        when 'chemistry' then array['stem','physical_science','chemistry','environmental']
        when 'civil engineering' then array['engineering','stem','transportation']
        when 'communications' then array['communications']
        when 'computer engineering' then array['computing','engineering','stem','manufacturing']
        when 'computer science' then array['computing','stem']
        when 'criminal justice' then array['social_science','criminal_justice']
        when 'cybersecurity' then array['computing','stem']
        when 'data science' then array['actuarial','computing','stem','mathematics']
        when 'early childhood education' then array['education']
        when 'economics' then array['business','finance','economics','actuarial','risk_management','social_science','public_policy']
        when 'education' then array['education']
        when 'electrical engineering' then array['engineering','stem','manufacturing']
        when 'elementary education' then array['education']
        when 'engineering' then array['engineering','stem','transportation','manufacturing']
        when 'english' then array['humanities']
        when 'entrepreneurship' then array['business']
        when 'environmental science' then array['stem','physical_science','biology','environmental','agriculture']
        when 'film studies' then array['arts']
        when 'finance' then array['business','finance','actuarial','risk_management']
        when 'french' then array['humanities']
        when 'health sciences' then array['health']
        when 'history' then array['humanities']
        when 'information technology' then array['computing','stem']
        when 'international business' then array['business']
        when 'international relations' then array['social_science','public_policy']
        when 'journalism' then array['communications']
        when 'kinesiology' then array['health']
        when 'management' then array['business','risk_management']
        when 'marketing' then array['business']
        when 'mass media arts' then array['communications']
        when 'mathematics' then array['actuarial','risk_management','stem','physical_science','mathematics']
        when 'mechanical engineering' then array['engineering','stem','manufacturing']
        when 'music' then array['arts']
        when 'nursing' then array['health']
        when 'nutrition' then array['health']
        when 'philosophy' then array['humanities']
        when 'physics' then array['stem','physical_science','physics']
        when 'political science' then array['social_science','public_policy']
        when 'pre-medicine' then array['biology','health']
        when 'psychology' then array['psychology','social_science']
        when 'public health' then array['health','public_policy']
        when 'public relations' then array['communications']
        when 'religious studies' then array['humanities']
        when 'secondary education' then array['education']
        when 'social work' then array['social_science','counseling']
        when 'sociology' then array['social_science']
        when 'spanish' then array['humanities']
        when 'special education' then array['education']
        when 'theater' then array['arts']
        when 'urban studies' then array['environmental','social_science','public_policy','transportation']
        when 'women''s studies' then array['humanities']
        else array[]::text[]
      end;

  with matched as (
    select
      s.name,
      s.award_amount,
      s.deadline,
      public.award_per_year_value(s) as per_year_value,
      s.recipient_type,
      exists (
        select 1
        from unnest(coalesce(r.identity, array[]::text[])) as id
        where id not in ('black', 'underrepresented_minority', 'hbcu', 'minority_serving_institution')
      ) as may_qualify
    from public.scholarships s
    join lateral (
      select * from public.eligibility_rules
      where scholarship_id = s.id
      limit 1
    ) r on true
    where s.is_active
      -- Credibility (2026-12-23): never match institutional money or awards
      -- requiring current grad/professional enrollment to AUC undergrads.
      and coalesce(s.recipient_type, 'unknown') <> 'institutional'
      and coalesce(r.enrollment_level, 'undergrad') not in ('grad_enrolled', 'professional')
      and (s.deadline is null or s.deadline::date >= current_date)
      -- School
      and (coalesce(cardinality(r.eligible_schools), 0) = 0
           or p_school = any (r.eligible_schools::text[]))
      -- Gender: single-sex schools hard-exclude; coed keep the award
      and (v_gender is null
           or coalesce(r.gender, 'any') = 'any'
           or r.gender = v_gender)
      -- GPA at the band's lower bound; stricter of the two minimums wins
      and v_gpa >= coalesce(greatest(r.min_gpa, s.min_gpa), 0)
      and (r.max_gpa is null or v_gpa <= r.max_gpa)
      -- Exact major list and/or field-of-study families
      and (
        (coalesce(cardinality(r.eligible_majors), 0) = 0
         and coalesce(cardinality(array_remove(r.fields, 'any')), 0) = 0)
        or lower(btrim(p_major)) = any (
             select lower(m) from unnest(coalesce(r.eligible_majors, array[]::text[])) as m
           )
        or r.fields && v_families
      )
  )
  select jsonb_build_object(
    'match_count', count(*) filter (where not may_qualify),
    'total_amount', coalesce(sum(per_year_value) filter (where not may_qualify), 0),
    'may_qualify_count', count(*) filter (where may_qualify),
    'examples', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', e.name,
        'award_amount', e.award_amount,
        'deadline', e.deadline
      ) order by e.deadline asc nulls last, e.award_amount desc)
      from (
        select name, award_amount, deadline
        from matched
        where not may_qualify
          and recipient_type in ('student', 'both')
          and per_year_value is not null
        order by deadline asc nulls last, award_amount desc
        limit 3
      ) e
    ), '[]'::jsonb)
  )
  into v_result
  from matched;

  return v_result;
end;
$$;

revoke all on function public.public_match_preview(text, text, text) from public;
grant execute on function public.public_match_preview(text, text, text)
  to anon, authenticated, service_role;

commit;
