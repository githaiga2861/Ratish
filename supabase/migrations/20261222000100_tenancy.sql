-- Tenancy and access model.
-- Every tenant table carries organisation_id NOT NULL. Child rows point at their parent with a
-- composite (organisation_id, id) key, so a row can never reference another organisation's record.

create schema if not exists app;
comment on schema app is 'Internal helpers. Not exposed through the API (see supabase/config.toml).';

create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 160),
  legal_name text,
  org_type text not null check (org_type in
    ('adult_family_home','assisted_living','home_care_agency','nursing_home','residential_care','long_term_care')),
  state text not null check (state ~ '^[A-Z]{2}$'),
  timezone text not null default 'America/Los_Angeles',
  idle_timeout_minutes int not null default 15 check (idle_timeout_minutes between 2 and 60),
  status text not null default 'active' check (status in ('active','suspended')),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.facilities (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict,
  name text not null check (length(btrim(name)) between 2 and 160),
  licence_number text,
  capacity int not null check (capacity between 1 and 2000),
  address_line1 text,
  city text,
  state text not null check (state ~ '^[A-Z]{2}$'),
  postal_code text,
  timezone text not null default 'America/Los_Angeles',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id)
);

-- Permission = (resource.action, scope). Scope lives on the role grant; the facilities and
-- residents it covers live on the membership.
create table public.permissions (
  key text primary key check (key ~ '^[a-z_]+\.[a-z_]+$'),
  description text not null
);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid references public.organisations on delete restrict, -- null = built-in role
  key text not null check (key ~ '^[a-z_]+$'),
  name text not null,
  description text not null default '',
  requires_mfa boolean not null default false,
  requires_expiry boolean not null default false,
  created_at timestamptz not null default now(),
  unique nulls not distinct (organisation_id, key)
);

create table public.role_permissions (
  role_id uuid not null references public.roles on delete cascade,
  permission_key text not null references public.permissions on delete restrict,
  scope text not null check (scope in ('assigned','facility','organisation')),
  primary key (role_id, permission_key)
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict,
  user_id uuid not null references auth.users on delete restrict,
  role_id uuid not null references public.roles on delete restrict,
  display_name text not null check (length(btrim(display_name)) between 1 and 160),
  email text not null,
  all_facilities boolean not null default false,
  facility_ids uuid[] not null default '{}',
  status text not null default 'active' check (status in ('active','deactivated')),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, user_id),
  unique (organisation_id, id)
);
create index memberships_user_idx on public.memberships (user_id, organisation_id);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict,
  email text not null check (email = lower(email) and email like '%_@_%'),
  role_id uuid not null references public.roles on delete restrict,
  all_facilities boolean not null default false,
  facility_ids uuid[] not null default '{}',
  access_expires_at timestamptz,
  token_hash text not null unique,
  expires_at timestamptz not null default now() + interval '7 days',
  invited_by uuid not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index invitations_org_idx on public.invitations (organisation_id, created_at desc);

create table public.subscriptions (
  organisation_id uuid primary key references public.organisations on delete restrict,
  plan text not null default 'professional' check (plan in ('essentials','professional','enterprise')),
  status text not null default 'trialing' check (status in ('trialing','active','past_due','paused','canceled')),
  trial_ends_at timestamptz,
  past_due_since timestamptz,
  current_period_end timestamptz,
  max_facilities int not null default 1,
  max_residents_per_facility int not null default 8,
  features text[] not null default '{}',
  paddle_customer_id text unique,
  paddle_subscription_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Identity-level resident record only. Clinical fields arrive in Phase 3.
create table public.residents (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict,
  facility_id uuid not null,
  first_name text not null check (length(btrim(first_name)) > 0),
  last_name text not null check (length(btrim(last_name)) > 0),
  preferred_name text,
  date_of_birth date,
  room text,
  status text not null default 'pre_admission' check (status in
    ('pre_admission','active','hospital','leave_of_absence','discharged','deceased')),
  admitted_on date,
  discharged_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, facility_id) references public.facilities (organisation_id, id) on delete restrict,
  check (discharged_on is null or admitted_on is null or discharged_on >= admitted_on)
);
create index residents_org_facility_idx on public.residents (organisation_id, facility_id, status);

create table public.resident_assignments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict,
  resident_id uuid not null,
  membership_id uuid not null,
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (organisation_id, resident_id) references public.residents (organisation_id, id) on delete restrict,
  foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id) on delete restrict
);
create unique index resident_assignments_current_idx
  on public.resident_assignments (membership_id, resident_id) where ended_at is null;
create index resident_assignments_org_idx on public.resident_assignments (organisation_id, resident_id);

-- Platform staff. Kept outside the tenant model: no tenant policy ever refers to this table.
create table app.platform_admins (
  user_id uuid primary key references auth.users on delete restrict,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- built-in roles and permissions
insert into public.permissions (key, description) values
  ('organisation.update','Change organisation settings'),
  ('billing.read','View subscription and billing'),
  ('facility.read','View facilities'),
  ('facility.create','Add facilities'),
  ('facility.update','Change facility details'),
  ('member.read','View staff access'),
  ('member.manage','Invite, change and deactivate staff access'),
  ('resident.read','View resident records'),
  ('resident.read_billing','View resident name, status and dates for billing'),
  ('resident.create','Add residents'),
  ('resident.update','Change resident records and assignments'),
  ('audit.read','View the audit log');

insert into public.roles (key, name, description, requires_mfa, requires_expiry) values
  ('org_admin','Organization Administrator','Everything within the organization',true,false),
  ('facility_manager','Facility Manager','Operations for assigned facilities',true,false),
  ('registered_nurse','Registered Nurse','Clinical oversight for assigned facilities',true,false),
  ('med_tech','LPN / Med Tech','Medication administration within scope',false,false),
  ('caregiver','Caregiver','Assigned residents only',false,false),
  ('billing_admin','Billing Administrator','Billing, with a limited resident view',true,false),
  ('licensor','Licensor / Inspector','Time-limited, read-only inspection access',false,true),
  ('family_member','Family Member / Guardian','No access until the Family Portal is released',false,false);

insert into public.role_permissions (role_id, permission_key, scope)
select r.id, p.key, 'organisation' from public.roles r cross join public.permissions p where r.key = 'org_admin';

insert into public.role_permissions (role_id, permission_key, scope)
select r.id, g.perm, g.scope from (values
  ('facility_manager','facility.read','facility'),
  ('facility_manager','facility.update','facility'),
  ('facility_manager','member.read','facility'),
  ('facility_manager','resident.read','facility'),
  ('facility_manager','resident.create','facility'),
  ('facility_manager','resident.update','facility'),
  ('registered_nurse','facility.read','facility'),
  ('registered_nurse','resident.read','facility'),
  ('registered_nurse','resident.update','facility'),
  ('med_tech','facility.read','facility'),
  ('med_tech','resident.read','facility'),
  ('caregiver','facility.read','facility'),
  ('caregiver','resident.read','assigned'),
  ('billing_admin','billing.read','organisation'),
  ('billing_admin','facility.read','organisation'),
  ('billing_admin','resident.read_billing','organisation'),
  ('licensor','facility.read','facility'),
  ('licensor','resident.read','facility')
) as g(role_key, perm, scope)
join public.roles r on r.key = g.role_key and r.organisation_id is null;
