-- Public match preview: the no-account teaser on the landing page.
--
-- Data-access decision: anon can already read every column of active
-- scholarships ("Public can read active scholarships", scoped to anon in
-- 20261208120000) and the landing page joins eligibility_rules.min_gpa, so
-- this feature does not need — and must not add — any new table access.
-- Instead it goes through one security-definer RPC that returns only
-- aggregates (match count, total dollars, may-qualify count) plus up to
-- three example name/amount/deadline rows. The catalog is never returned
-- in bulk, no application_url or rule detail leaves the server, and if
-- anon table reads are tightened later this keeps working unchanged.
--
-- Eligibility mirrors src/lib/eligibility.ts checkEligibility for the
-- criteria a teaser can know: school, gender (inferred from single-sex
-- schools; coed schools keep gender-specific awards, as in the app), GPA,
-- exact-major / field-family, and identity criteria (those matches are
-- counted separately as may-qualify and excluded from the $ total, same
-- as the dashboard). Class year / graduation year / grad-bound are not
-- collected, so they are not checked — the UI labels the result an
-- estimate. GPA arrives as a band and is matched at the band's lower
-- bound, so the count is conservative.
--
-- The major -> field-family mapping below is generated from FAMILIES in
-- src/lib/eligibility.ts. If FAMILIES changes there, regenerate this
-- case expression (and the copy in supabase/functions/_shared).

begin;

create function public.public_match_preview(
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
    'total_amount', coalesce(sum(award_amount) filter (where not may_qualify), 0),
    'may_qualify_count', count(*) filter (where may_qualify),
    'examples', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', e.name,
        'award_amount', e.award_amount,
        'deadline', e.deadline
      ) order by e.award_amount desc)
      from (
        select name, award_amount, deadline
        from matched
        where not may_qualify
        order by award_amount desc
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
