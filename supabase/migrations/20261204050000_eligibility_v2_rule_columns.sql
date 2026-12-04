alter table public.eligibility_rules
  add column if not exists gender text not null default 'any' check (gender in ('any','female','male')),
  add column if not exists fields text[] not null default '{}',
  add column if not exists enrollment_level text not null default 'undergrad' check (enrollment_level in ('undergrad','grad_bound')),
  add column if not exists identity text[] not null default '{}',
  add column if not exists requires_nomination boolean not null default false;
