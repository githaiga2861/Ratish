-- CareSync database setup, for a NEW Supabase project.
-- Paste this whole file into the SQL editor and press Run, once. Either all of it is applied or none of it.
-- It contains no demo data. Made by scripts/build-setup-sql.mjs, so don't edit it by hand.

begin;

do $$ begin
  if to_regclass('public.organisations') is not null then
    raise exception 'CareSync is already set up in this project. Nothing was changed.';
  end if;
end $$;

-- ===== 20261222000100_tenancy.sql =====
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

-- ===== 20261222000200_access_control.sql =====
-- Access decisions. Policies read live membership rows, never role claims baked into the token,
-- so deactivating someone takes effect on their very next request.

create function app.mfa_satisfied(p_required boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  -- Second factor is needed when the role demands it, or when the user has turned it on.
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    or (not p_required and not exists (
      select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status::text = 'verified'));
$$;

create function app.is_member(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m join public.roles r on r.id = m.role_id
    where m.organisation_id = p_org and m.user_id = (select auth.uid()) and m.status = 'active'
      and (m.expires_at is null or m.expires_at > now())
      and app.mfa_satisfied(r.requires_mfa));
$$;

create function app.can(p_org uuid, p_permission text, p_facility uuid default null, p_resident uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.memberships m
    join public.roles r on r.id = m.role_id
    join public.role_permissions rp on rp.role_id = r.id and rp.permission_key = p_permission
    where m.organisation_id = p_org and m.user_id = (select auth.uid()) and m.status = 'active'
      and (m.expires_at is null or m.expires_at > now())
      and app.mfa_satisfied(r.requires_mfa)
      and case rp.scope
        when 'organisation' then true
        when 'facility' then p_facility is not null and (m.all_facilities or p_facility = any (m.facility_ids))
        when 'assigned' then p_facility is not null and (m.all_facilities or p_facility = any (m.facility_ids))
          and exists (select 1 from public.resident_assignments ra
            where ra.membership_id = m.id and ra.resident_id = p_resident and ra.ended_at is null)
        else false end);
$$;

-- Lapsed or suspended organisations become read-only. They never lose access to their records.
create function app.org_writable(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organisations o join public.subscriptions s on s.organisation_id = o.id
    where o.id = p_org and o.status = 'active' and case s.status
      when 'active' then true
      when 'trialing' then s.trial_ends_at > now()
      when 'past_due' then s.past_due_since > now() - interval '7 days'
      else false end);
$$;

create function app.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    and exists (select 1 from app.platform_admins where user_id = (select auth.uid()));
$$;

-- ------------------------------------------------------------------------------- integrity guards
create function app.touch_row() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.organisation_id is distinct from old.organisation_id then
    raise exception 'organisation_id cannot be changed' using errcode = '42501';
  end if;
  if to_jsonb(new) ? 'updated_at' then new.updated_at := now(); end if;
  return new;
end $$;

create function app.touch_organisation() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

create trigger touch before update on public.organisations for each row execute function app.touch_organisation();
create trigger touch before update on public.facilities for each row execute function app.touch_row();
create trigger touch before update on public.memberships for each row execute function app.touch_row();
create trigger touch before update on public.subscriptions for each row execute function app.touch_row();
create trigger touch before update on public.residents for each row execute function app.touch_row();
create trigger touch before update on public.resident_assignments for each row execute function app.touch_row();

create function app.check_access_grant(p_org uuid, p_role uuid, p_facility_ids uuid[], p_expires timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare v_role public.roles;
begin
  select * into v_role from public.roles where id = p_role and (organisation_id is null or organisation_id = p_org);
  if not found then raise exception 'Role does not belong to this organization' using errcode = '23514'; end if;
  if v_role.requires_expiry and p_expires is null then
    raise exception 'This role needs an access end date' using errcode = '23514';
  end if;
  if exists (select 1 from unnest(p_facility_ids) f(id)
             where not exists (select 1 from public.facilities x where x.id = f.id and x.organisation_id = p_org)) then
    raise exception 'Facility does not belong to this organization' using errcode = '23514';
  end if;
end $$;

create function app.guard_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_admin uuid := (select id from public.roles where key = 'org_admin' and organisation_id is null);
begin
  perform app.check_access_grant(new.organisation_id, new.role_id, new.facility_ids, new.expires_at);
  if tg_op = 'UPDATE' then
    if new.user_id <> old.user_id then
      raise exception 'A membership cannot be moved to another person' using errcode = '42501';
    end if;
    if old.user_id = (select auth.uid()) and (new.role_id, new.status, new.all_facilities, new.facility_ids, new.expires_at)
        is distinct from (old.role_id, old.status, old.all_facilities, old.facility_ids, old.expires_at) then
      raise exception 'You cannot change your own access' using errcode = '42501';
    end if;
    if old.role_id = v_admin and old.status = 'active'
       and (new.role_id <> v_admin or new.status <> 'active' or new.expires_at is not null) then
      -- Lock so that two admins removing each other at the same moment cannot both succeed.
      perform 1 from public.organisations where id = old.organisation_id for update;
      if not exists (select 1 from public.memberships where organisation_id = old.organisation_id and id <> old.id
                     and role_id = v_admin and status = 'active' and expires_at is null) then
        raise exception 'An organization must keep at least one administrator' using errcode = '23514';
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger guard before insert or update on public.memberships for each row execute function app.guard_membership();

-- ---------------------------------------------------------------------------------------- grants
-- Supabase grants everything on public tables by default. Start from nothing instead.
revoke all on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges revoke execute on functions from public;
revoke execute on all functions in schema app from public, anon, authenticated;

grant usage on schema app to authenticated;
grant execute on function app.is_member(uuid), app.can(uuid,text,uuid,uuid), app.org_writable(uuid) to authenticated;

grant select on public.organisations, public.facilities, public.permissions, public.roles, public.role_permissions,
  public.memberships, public.subscriptions, public.residents, public.resident_assignments to authenticated;
grant select (id, organisation_id, email, role_id, all_facilities, facility_ids, access_expires_at, expires_at,
  invited_by, accepted_at, revoked_at, created_at) on public.invitations to authenticated; -- not token_hash
grant update (name, legal_name, timezone, idle_timeout_minutes) on public.organisations to authenticated;
grant insert (organisation_id, name, licence_number, capacity, address_line1, city, state, postal_code, timezone)
  on public.facilities to authenticated;
grant update (name, licence_number, capacity, address_line1, city, state, postal_code, timezone, archived_at)
  on public.facilities to authenticated;
grant update (role_id, display_name, all_facilities, facility_ids, status, expires_at) on public.memberships to authenticated;
grant insert (organisation_id, facility_id, first_name, last_name, preferred_name, date_of_birth, room, status, admitted_on)
  on public.residents to authenticated;
grant update (facility_id, first_name, last_name, preferred_name, date_of_birth, room, status, admitted_on, discharged_on)
  on public.residents to authenticated;
grant insert (organisation_id, resident_id, membership_id) on public.resident_assignments to authenticated;
grant update (ended_at) on public.resident_assignments to authenticated;
-- No DELETE grant exists anywhere: records are archived, ended or deactivated.

-- -------------------------------------------------------------------------------------- policies
alter table public.organisations enable row level security;
alter table public.facilities enable row level security;
alter table public.permissions enable row level security;
alter table public.roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.memberships enable row level security;
alter table public.invitations enable row level security;
alter table public.subscriptions enable row level security;
alter table public.residents enable row level security;
alter table public.resident_assignments enable row level security;
alter table app.platform_admins enable row level security;

create policy read on public.organisations for select to authenticated using (app.is_member(id));
create policy change on public.organisations for update to authenticated
  using (app.can(id,'organisation.update') and app.org_writable(id)) with check (app.can(id,'organisation.update'));

create policy read on public.facilities for select to authenticated using (app.can(organisation_id,'facility.read',id));
create policy add on public.facilities for insert to authenticated
  with check (app.can(organisation_id,'facility.create') and app.org_writable(organisation_id));
create policy change on public.facilities for update to authenticated
  using (app.can(organisation_id,'facility.update',id) and app.org_writable(organisation_id))
  with check (app.can(organisation_id,'facility.update',id));

create policy read on public.permissions for select to authenticated using (true);
create policy read on public.roles for select to authenticated
  using (organisation_id is null or app.is_member(organisation_id));
create policy read on public.role_permissions for select to authenticated
  using (exists (select 1 from public.roles r where r.id = role_id)); -- filtered by the roles policy

create policy read on public.memberships for select to authenticated using (
  app.can(organisation_id,'member.read')
  or exists (select 1 from unnest(facility_ids) f where app.can(organisation_id,'member.read',f))
  or (user_id = (select auth.uid()) and app.is_member(organisation_id)));
-- Allowed even when the subscription has lapsed: revoking access is a security control.
create policy change on public.memberships for update to authenticated
  using (app.can(organisation_id,'member.manage')) with check (app.can(organisation_id,'member.manage'));

create policy read on public.invitations for select to authenticated using (app.can(organisation_id,'member.manage'));
create policy read on public.subscriptions for select to authenticated using (app.can(organisation_id,'billing.read'));

create policy read on public.residents for select to authenticated
  using (app.can(organisation_id,'resident.read',facility_id,id));
create policy add on public.residents for insert to authenticated
  with check (app.can(organisation_id,'resident.create',facility_id) and app.org_writable(organisation_id));
create policy change on public.residents for update to authenticated
  using (app.can(organisation_id,'resident.update',facility_id,id) and app.org_writable(organisation_id))
  with check (app.can(organisation_id,'resident.update',facility_id,id));

create function app.can_for_resident(p_org uuid, p_permission text, p_resident uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.residents r where r.id = p_resident and r.organisation_id = p_org
    and app.can(p_org, p_permission, r.facility_id, r.id));
$$;
grant execute on function app.can_for_resident(uuid,text,uuid) to authenticated;

create policy read on public.resident_assignments for select to authenticated
  using (app.can_for_resident(organisation_id,'resident.read',resident_id));
create policy add on public.resident_assignments for insert to authenticated
  with check (app.can_for_resident(organisation_id,'resident.update',resident_id) and app.org_writable(organisation_id));
create policy change on public.resident_assignments for update to authenticated
  using (app.can_for_resident(organisation_id,'resident.update',resident_id))
  with check (app.can_for_resident(organisation_id,'resident.update',resident_id));

-- ===== 20261222000300_audit.sql =====
-- Append-only audit trail, written by triggers.
create table public.audit_log (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  organisation_id uuid, -- null only for platform-level events
  actor_id uuid,        -- null for system jobs
  actor_role text not null,
  action text not null check (action in ('insert','update','delete','view','platform')),
  table_name text not null,
  record_id text,
  before jsonb,
  after jsonb,
  ip text,
  user_agent text
);
create index audit_log_org_time_idx on public.audit_log (organisation_id, occurred_at desc, id desc);
create index audit_log_record_idx on public.audit_log (organisation_id, table_name, record_id);

create function app.write_audit(p_org uuid, p_action text, p_table text, p_record text, p_before jsonb, p_after jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare h jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
begin
  insert into public.audit_log (organisation_id, actor_id, actor_role, action, table_name, record_id, before, after, ip, user_agent)
  values (p_org, (select auth.uid()), coalesce(auth.jwt() ->> 'role', session_user::text), p_action, p_table, p_record,
    p_before, p_after,
    -- The app server passes the visitor's address on; it is informational, not proof of origin.
    left(coalesce(h ->> 'x-caresync-client-ip', split_part(h ->> 'x-forwarded-for', ',', 1)), 64),
    left(coalesce(h ->> 'x-caresync-user-agent', h ->> 'user-agent'), 400));
end $$;

create function app.audit_row() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) - 'token_hash' end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) - 'token_hash' end;
  r jsonb := coalesce(n, o);
begin
  if tg_op = 'UPDATE' and (o - 'updated_at') = (n - 'updated_at') then return null; end if;
  perform app.write_audit(
    (case when tg_table_name = 'organisations' then r ->> 'id' else r ->> 'organisation_id' end)::uuid,
    lower(tg_op), tg_table_name, coalesce(r ->> 'id', r ->> 'organisation_id'), o, n);
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['organisations','facilities','roles','memberships','invitations','subscriptions','residents','resident_assignments'] loop
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit_row()', t);
  end loop;
end $$;

create function app.refuse_change() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'The audit log is append-only' using errcode = '42501'; end $$;
create trigger append_only before update or delete on public.audit_log for each row execute function app.refuse_change();
create trigger append_only_truncate before truncate on public.audit_log execute function app.refuse_change();

alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated, service_role;
grant select on public.audit_log to authenticated, service_role;
create policy read on public.audit_log for select to authenticated using (app.can(organisation_id,'audit.read'));

-- Call when a sensitive record is opened. Returns the record so the view and its log entry cannot drift apart.
create function public.open_resident(p_id uuid) returns setof public.residents
language plpgsql security definer set search_path = '' as $$
declare r public.residents;
begin
  select * into r from public.residents where id = p_id;
  if not found or not app.can(r.organisation_id,'resident.read',r.facility_id,r.id) then return; end if;
  perform app.write_audit(r.organisation_id,'view','residents',r.id::text,null,null);
  return next r;
end $$;
revoke execute on function app.write_audit(uuid,text,text,text,jsonb,jsonb), app.audit_row(), app.refuse_change(), public.open_resident(uuid) from public, anon, authenticated;
grant execute on function public.open_resident(uuid) to authenticated;

-- ===== 20261222000400_functions.sql =====
-- Entry points the application calls. Each re-checks who is asking.

-- The caller's workspaces. Works before the second factor so that sign-in can ask for it.
-- Returns names only, never tenant data.
create function public.my_workspaces()
returns table (organisation_id uuid, organisation_name text, role_id uuid, role_key text, role_name text, requires_mfa boolean,
  idle_timeout_minutes int, is_demo boolean, writable boolean)
language sql stable security definer set search_path = '' as $$
  select o.id, o.name, r.id, r.key, r.name, r.requires_mfa, o.idle_timeout_minutes, o.is_demo, app.org_writable(o.id)
  from public.memberships m join public.organisations o on o.id = m.organisation_id join public.roles r on r.id = m.role_id
  where m.user_id = (select auth.uid()) and m.status = 'active' and (m.expires_at is null or m.expires_at > now())
  order by o.name;
$$;

create function public.create_organisation(p_name text, p_org_type text, p_state text, p_timezone text, p_display_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_user uuid := (select auth.uid()); v_email text;
begin
  select email into v_email from auth.users where id = v_user and email_confirmed_at is not null;
  if v_email is null then raise exception 'Confirm your email address first' using errcode = '42501'; end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'Unknown time zone' using errcode = '23514';
  end if;
  insert into public.organisations (name, org_type, state, timezone)
    values (btrim(p_name), p_org_type, p_state, p_timezone) returning id into v_org;
  insert into public.subscriptions (organisation_id, status, trial_ends_at) values (v_org, 'trialing', now() + interval '30 days');
  insert into public.memberships (organisation_id, user_id, role_id, display_name, email, all_facilities)
    select v_org, v_user, id, btrim(p_display_name), v_email, true from public.roles where key = 'org_admin' and organisation_id is null;
  return v_org;
end $$;

-- Returns the one-time token; only its hash is stored.
create function public.create_invitation(p_org uuid, p_email text, p_role_key text, p_all_facilities boolean default false,
  p_facility_ids uuid[] default '{}', p_access_expires_at timestamptz default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_role uuid; v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not app.can(p_org,'member.manage') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not app.org_writable(p_org) then raise exception 'This organization is read-only' using errcode = '42501'; end if;
  select id into v_role from public.roles where key = p_role_key and (organisation_id = p_org or organisation_id is null)
    order by organisation_id nulls last limit 1;
  perform app.check_access_grant(p_org, v_role, p_facility_ids, p_access_expires_at);
  insert into public.invitations (organisation_id, email, role_id, all_facilities, facility_ids, access_expires_at, token_hash, invited_by)
    values (p_org, lower(btrim(p_email)), v_role, p_all_facilities, p_facility_ids, p_access_expires_at,
      encode(sha256(convert_to(v_token,'UTF8')),'hex'), (select auth.uid()));
  return v_token;
end $$;

create function public.accept_invitation(p_token text, p_display_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i public.invitations; v_email text;
begin
  select lower(email) into v_email from auth.users where id = (select auth.uid()) and email_confirmed_at is not null;
  select * into i from public.invitations where token_hash = encode(sha256(convert_to(p_token,'UTF8')),'hex') for update;
  -- One message for every failure, so a stolen link reveals nothing.
  if not found or v_email is distinct from i.email or i.accepted_at is not null or i.revoked_at is not null or i.expires_at <= now()
     or exists (select 1 from public.memberships where organisation_id = i.organisation_id and user_id = (select auth.uid())) then
    raise exception 'This invitation is not valid for your account' using errcode = '42501';
  end if;
  insert into public.memberships (organisation_id, user_id, role_id, display_name, email, all_facilities, facility_ids, expires_at)
    values (i.organisation_id, (select auth.uid()), i.role_id, btrim(p_display_name), v_email, i.all_facilities, i.facility_ids, i.access_expires_at);
  update public.invitations set accepted_at = now() where id = i.id;
  return i.organisation_id;
end $$;

-- Dashboard counts. Runs with the caller's rights, so each person counts only what they may see.
create function public.workspace_summary(p_org uuid)
returns table (facilities bigint, beds bigint, residents bigint, staff bigint)
language sql stable security invoker set search_path = '' as $$
  select
    (select count(*) from public.facilities where organisation_id = p_org and archived_at is null),
    (select coalesce(sum(capacity),0) from public.facilities where organisation_id = p_org and archived_at is null),
    (select count(*) from public.residents where organisation_id = p_org and status in ('active','hospital','leave_of_absence')),
    (select count(*) from public.memberships where organisation_id = p_org and status = 'active');
$$;

-- Billing sees names, status and dates only, never the resident record.
create function public.billing_residents(p_org uuid)
returns table (id uuid, facility_id uuid, first_name text, last_name text, status text, admitted_on date, discharged_on date)
language sql stable security definer set search_path = '' as $$
  select r.id, r.facility_id, r.first_name, r.last_name, r.status, r.admitted_on, r.discharged_on
  from public.residents r where r.organisation_id = p_org and app.can(p_org,'resident.read_billing') order by r.last_name, r.first_name;
$$;

-- ------------------------------------------------------------------------------ Super Admin console
create function public.is_platform_admin(out is_admin boolean, out needs_mfa boolean)
language sql stable security definer set search_path = '' as $$
  select app.is_platform_admin(), exists (select 1 from app.platform_admins where user_id = (select auth.uid()));
$$;

create function public.platform_organisations()
returns table (id uuid, name text, org_type text, state text, status text, is_demo boolean, created_at timestamptz,
  plan text, subscription_status text, trial_ends_at timestamptz, facility_count bigint, active_staff bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query select o.id, o.name, o.org_type, o.state, o.status, o.is_demo, o.created_at, s.plan, s.status, s.trial_ends_at,
    (select count(*) from public.facilities f where f.organisation_id = o.id and f.archived_at is null),
    (select count(*) from public.memberships m where m.organisation_id = o.id and m.status = 'active')
  from public.organisations o join public.subscriptions s on s.organisation_id = o.id order by o.created_at desc;
end $$;

create function public.platform_set_organisation_status(p_org uuid, p_status text, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_reason,''))) < 5 then raise exception 'Give a reason' using errcode = '23514'; end if;
  update public.organisations set status = p_status where id = p_org;
  if not found then raise exception 'Organization not found' using errcode = 'P0002'; end if;
  perform app.write_audit(p_org,'platform','organisations',p_org::text,null,
    jsonb_build_object('status',p_status,'reason',btrim(p_reason)));
end $$;

-- ------------------------------------------------------------ lockout: 5 failed passwords, 30 minutes
create table app.password_failures (
  user_id uuid primary key references auth.users on delete cascade,
  failed_count int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table app.password_failures enable row level security;

-- Supabase Auth calls this on every password attempt (see [auth.hook] in supabase/config.toml).
create function app.hook_password_verification(event jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := (event ->> 'user_id')::uuid; f app.password_failures;
  v_reject constant jsonb := '{"decision":"reject","message":"Too many attempts. Try again in 30 minutes.","should_logout_user":false}';
begin
  insert into app.password_failures (user_id) values (v_user) on conflict (user_id) do nothing;
  select * into f from app.password_failures where user_id = v_user for update;
  if f.locked_until > now() then return v_reject; end if;
  if (event ->> 'valid')::boolean then
    delete from app.password_failures where user_id = v_user;
    return '{"decision":"continue"}';
  end if;
  if f.locked_until is not null or f.updated_at < now() - interval '30 minutes' then f.failed_count := 0; end if;
  update app.password_failures set failed_count = f.failed_count + 1, updated_at = now(),
    locked_until = case when f.failed_count + 1 >= 5 then now() + interval '30 minutes' end where user_id = v_user;
  if f.failed_count + 1 >= 5 then return v_reject; end if;
  return '{"decision":"continue"}';
end $$;

-- -------------------------------------------------------------------------------------------- grants
revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema app from public, anon;
grant execute on function public.open_resident(uuid), public.my_workspaces(),
  public.create_organisation(text,text,text,text,text), public.create_invitation(uuid,text,text,boolean,uuid[],timestamptz),
  public.accept_invitation(text,text), public.workspace_summary(uuid), public.billing_residents(uuid),
  public.is_platform_admin(), public.platform_organisations(), public.platform_set_organisation_status(uuid,text,text)
  to authenticated;
grant usage on schema app to supabase_auth_admin;
grant execute on function app.hook_password_verification(jsonb) to supabase_auth_admin;

-- ===== 20261222000500_sales_leads.sql =====
-- Website enquiries. Platform data, not tenant data: no tenant can see this table.
create table app.sales_leads (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('trial','demo','contact','newsletter')),
  name text check (length(name) <= 160),
  email text not null check (length(email) <= 254 and email like '%_@_%'),
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object' and pg_column_size(details) < 8000),
  status text not null default 'new' check (status in ('new','contacted','closed')),
  ip_hash text,
  created_at timestamptz not null default now()
);
create index sales_leads_time_idx on app.sales_leads (created_at desc, id);
create index sales_leads_email_idx on app.sales_leads (email, created_at);
create index sales_leads_ip_idx on app.sales_leads (ip_hash, created_at);
alter table app.sales_leads enable row level security;
revoke all on app.sales_leads from public, anon, authenticated;

-- The only function that a signed-out visitor may call.
create function public.submit_lead(p_kind text, p_email text, p_name text default null, p_details jsonb default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_ip text := nullif(coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb ->> 'x-caresync-client-ip', '');
  v_hash text := encode(sha256(convert_to(v_ip, 'UTF8')), 'hex');
  v_email text := lower(btrim(p_email));
begin
  if (select count(*) from app.sales_leads where email = v_email and created_at > now() - interval '1 day') >= 5
     or (v_hash is not null and (select count(*) from app.sales_leads where ip_hash = v_hash and created_at > now() - interval '1 hour') >= 10) then
    raise exception 'Too many requests. Try again later' using errcode = '42501';
  end if;
  if p_kind = 'newsletter' and exists (select 1 from app.sales_leads where kind = 'newsletter' and email = v_email) then return; end if;
  insert into app.sales_leads (kind, name, email, details, ip_hash) values (p_kind, nullif(btrim(p_name), ''), v_email, p_details, v_hash);
end $$;

create function public.platform_leads()
returns table (id uuid, kind text, name text, email text, details jsonb, status text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query select l.id, l.kind, l.name, l.email, l.details, l.status, l.created_at from app.sales_leads l
    order by l.status = 'new' desc, l.created_at desc limit 500;
end $$;

create function public.platform_set_lead_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  update app.sales_leads set status = p_status where id = p_id;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
end $$;

revoke execute on function public.submit_lead(text,text,text,jsonb), public.platform_leads(), public.platform_set_lead_status(uuid,text) from public, anon, authenticated;
grant execute on function public.submit_lead(text,text,text,jsonb) to anon, authenticated;
grant execute on function public.platform_leads(), public.platform_set_lead_status(uuid,text) to authenticated;

-- ===== 20261222000600_onboarding_billing.sql =====
-- Phase 2: sign-up, onboarding, invitations, plan limits and Paddle billing.

alter table public.organisations
  add column npi text check (npi ~ '^\d{10}$'),
  add column address_line1 text, add column city text, add column postal_code text,
  add column expected_facilities int check (expected_facilities > 0), add column expected_beds int check (expected_beds > 0),
  -- A reminder rule only. Staff can always write more notes, whatever this says.
  add column note_expectation text not null default 'per_shift' check (note_expectation in ('per_shift','per_day')),
  add column required_documents text[] not null default '{care_plan,rights_notice,physician_orders,code_status}'
    check (required_documents <@ '{care_plan,rights_notice,physician_orders,code_status,disclosure_of_services,belongings_inventory,admission_agreement}'::text[]),
  add column settings_reviewed_at timestamptz,
  add column onboarding_skipped text[] not null default '{}' check (onboarding_skipped <@ '{staff,residents}'::text[]),
  add column onboarding_dismissed_at timestamptz,
  add column baa_signed_at timestamptz; -- null = practice mode, invented residents only
grant update (npi, address_line1, city, postal_code, note_expectation, required_documents, settings_reviewed_at,
  onboarding_skipped, onboarding_dismissed_at) on public.organisations to authenticated;

create table public.facility_settings (
  facility_id uuid primary key,
  organisation_id uuid not null references public.organisations on delete restrict,
  day_start time not null default '07:00',
  evening_start time default '15:00', -- null for homes that run two shifts
  night_start time not null default '23:00',
  med_pass_times time[] not null default '{08:00,12:00,17:00,20:00}' check (cardinality(med_pass_times) between 1 and 12),
  updated_at timestamptz not null default now(),
  foreign key (organisation_id, facility_id) references public.facilities (organisation_id, id) on delete restrict,
  check (day_start < night_start and (evening_start is null or (day_start < evening_start and evening_start < night_start)))
);
create index facility_settings_org_idx on public.facility_settings (organisation_id);
create trigger touch before update on public.facility_settings for each row execute function app.touch_row();
create trigger audit after insert or update or delete on public.facility_settings for each row execute function app.audit_row();
alter table public.facility_settings enable row level security;
revoke all on public.facility_settings from anon, authenticated;
grant select on public.facility_settings to authenticated;
grant update (day_start, evening_start, night_start, med_pass_times) on public.facility_settings to authenticated;
create policy read on public.facility_settings for select to authenticated using (app.can(organisation_id,'facility.read',facility_id));
create policy change on public.facility_settings for update to authenticated
  using (app.can(organisation_id,'facility.update',facility_id) and app.org_writable(organisation_id))
  with check (app.can(organisation_id,'facility.update',facility_id));

create function app.add_facility_settings() returns trigger language plpgsql security definer set search_path = '' as $$
begin insert into public.facility_settings (facility_id, organisation_id) values (new.id, new.organisation_id); return null; end $$;
create trigger add_settings after insert on public.facilities for each row execute function app.add_facility_settings();
insert into public.facility_settings (facility_id, organisation_id) select id, organisation_id from public.facilities;

-- ------------------------------------------------------------------------------------ plan limits
create function app.enforce_facility_limit() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_max int;
begin
  if new.archived_at is not null or (tg_op = 'UPDATE' and old.archived_at is null) then return new; end if;
  select max_facilities into v_max from public.subscriptions where organisation_id = new.organisation_id for update;
  if (select count(*) from public.facilities where organisation_id = new.organisation_id and archived_at is null) >= v_max then
    raise exception 'Your plan covers % %. Change your plan to add another', v_max, case v_max when 1 then 'facility' else 'facilities' end using errcode = 'CS402';
  end if;
  return new;
end $$;
create trigger plan_limit before insert or update of archived_at on public.facilities for each row execute function app.enforce_facility_limit();

-- Stops new admissions beyond the plan. It never touches records of residents who are already there.
create function app.enforce_resident_limit() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_max int; v_left constant text[] := '{discharged,deceased}';
begin
  if new.status = any (v_left) then return new; end if;
  if tg_op = 'UPDATE' and old.status <> all (v_left) and old.facility_id = new.facility_id then return new; end if;
  select max_residents_per_facility into v_max from public.subscriptions where organisation_id = new.organisation_id for update;
  if (select count(*) from public.residents where organisation_id = new.organisation_id and facility_id = new.facility_id
      and id <> new.id and status <> all (v_left)) >= v_max then
    raise exception 'Your plan covers % residents in each facility. Change your plan to add more', v_max using errcode = 'CS402';
  end if;
  return new;
end $$;
create trigger plan_limit before insert or update of status, facility_id on public.residents for each row execute function app.enforce_resident_limit();

-- ---------------------------------------------------------------------------------- organisations
drop function public.create_organisation(text,text,text,text,text);
create function public.create_organisation(p_name text, p_org_type text, p_state text, p_timezone text, p_display_name text,
  p_facilities int default null, p_beds int default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_user uuid := (select auth.uid()); v_email text;
begin
  select email into v_email from auth.users where id = v_user and email_confirmed_at is not null;
  if v_email is null then raise exception 'Confirm your email address first' using errcode = '42501'; end if;
  if (select count(*) from public.memberships m join public.roles r on r.id = m.role_id
      where m.user_id = v_user and r.key = 'org_admin' and m.created_at > now() - interval '1 day') >= 3 then
    raise exception 'You have created several workspaces today. Try again tomorrow' using errcode = '42501';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'Unknown time zone' using errcode = '23514';
  end if;
  insert into public.organisations (name, org_type, state, timezone, expected_facilities, expected_beds)
    values (btrim(p_name), p_org_type, p_state, p_timezone, p_facilities, p_beds) returning id into v_org;
  insert into public.subscriptions (organisation_id, status, trial_ends_at, max_facilities, features)
    values (v_org, 'trialing', now() + interval '30 days', least(greatest(coalesce(p_facilities, 1), 3), 10), app.plan_features('professional'));
  insert into public.memberships (organisation_id, user_id, role_id, display_name, email, all_facilities)
    select v_org, v_user, id, btrim(p_display_name), v_email, true from public.roles where key = 'org_admin' and organisation_id is null;
  return v_org;
end $$;

create function app.plan_features(p_plan text) returns text[] language sql immutable set search_path = '' as $$
  select case p_plan
    when 'essentials' then '{}'::text[]
    when 'professional' then '{billing,nurse_delegation,forms,family_portal,text_alerts,custom_roles}'
    else '{billing,nurse_delegation,forms,family_portal,text_alerts,custom_roles,multi_facility,evv,sso,api}' end;
$$;

drop function public.my_workspaces();
create function public.my_workspaces()
returns table (organisation_id uuid, organisation_name text, role_id uuid, role_key text, role_name text, requires_mfa boolean,
  idle_timeout_minutes int, is_demo boolean, writable boolean, practice_mode boolean, organisation_status text,
  subscription_status text, trial_ends_at timestamptz, past_due_since timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.id, o.name, r.id, r.key, r.name, r.requires_mfa, o.idle_timeout_minutes, o.is_demo, app.org_writable(o.id),
    o.baa_signed_at is null and not o.is_demo, o.status, s.status, s.trial_ends_at, s.past_due_since
  from public.memberships m join public.organisations o on o.id = m.organisation_id join public.roles r on r.id = m.role_id
    join public.subscriptions s on s.organisation_id = o.id
  where m.user_id = (select auth.uid()) and m.status = 'active' and (m.expires_at is null or m.expires_at > now())
  order by o.name;
$$;

-- Progress is read from the real records, so it is always true and can be resumed from anywhere.
create function public.onboarding_state(p_org uuid)
returns table (organisation boolean, facility boolean, staff boolean, residents boolean, settings boolean, skipped text[], dismissed boolean)
language sql stable security invoker set search_path = '' as $$
  select o.legal_name is not null,
    exists (select 1 from public.facilities f where f.organisation_id = o.id and f.archived_at is null),
    exists (select 1 from public.invitations i where i.organisation_id = o.id) or (select count(*) from public.memberships m where m.organisation_id = o.id) > 1,
    exists (select 1 from public.residents r where r.organisation_id = o.id),
    o.settings_reviewed_at is not null, o.onboarding_skipped, o.onboarding_dismissed_at is not null
  from public.organisations o where o.id = p_org;
$$;

create function public.platform_record_baa(p_org uuid, p_reference text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if length(btrim(coalesce(p_reference,''))) < 5 then raise exception 'Say where the signed agreement is kept' using errcode = '23514'; end if;
  update public.organisations set baa_signed_at = now() where id = p_org and baa_signed_at is null;
  if not found then raise exception 'This agreement is already recorded' using errcode = '23514'; end if;
  perform app.write_audit(p_org,'platform','organisations',p_org::text,null,
    jsonb_build_object('reason','Business associate agreement signed: ' || btrim(p_reference)));
end $$;

drop function public.platform_organisations();
create function public.platform_organisations()
returns table (id uuid, name text, org_type text, state text, status text, is_demo boolean, created_at timestamptz,
  plan text, subscription_status text, trial_ends_at timestamptz, facility_count bigint, active_staff bigint, baa_signed boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_platform_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query select o.id, o.name, o.org_type, o.state, o.status, o.is_demo, o.created_at, s.plan, s.status, s.trial_ends_at,
    (select count(*) from public.facilities f where f.organisation_id = o.id and f.archived_at is null),
    (select count(*) from public.memberships m where m.organisation_id = o.id and m.status = 'active'), o.baa_signed_at is not null
  from public.organisations o join public.subscriptions s on s.organisation_id = o.id order by o.created_at desc;
end $$;

-- ------------------------------------------------------------------------------------ invitations
create or replace function public.create_invitation(p_org uuid, p_email text, p_role_key text, p_all_facilities boolean default false,
  p_facility_ids uuid[] default '{}', p_access_expires_at timestamptz default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_role uuid; v_email text := lower(btrim(p_email)); v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not app.can(p_org,'member.manage') then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not app.org_writable(p_org) then raise exception 'This organization is read-only' using errcode = '42501'; end if;
  if exists (select 1 from public.memberships where organisation_id = p_org and lower(email) = v_email) then
    raise exception '% already has access here. Change it in the staff list', v_email using errcode = '23514';
  end if;
  select id into v_role from public.roles where key = p_role_key and (organisation_id = p_org or organisation_id is null)
    order by organisation_id nulls last limit 1;
  perform app.check_access_grant(p_org, v_role, p_facility_ids, p_access_expires_at);
  -- A new invitation replaces an open one, so only the latest link works.
  update public.invitations set revoked_at = now()
    where organisation_id = p_org and email = v_email and accepted_at is null and revoked_at is null;
  insert into public.invitations (organisation_id, email, role_id, all_facilities, facility_ids, access_expires_at, token_hash, invited_by)
    values (p_org, v_email, v_role, p_all_facilities, p_facility_ids, p_access_expires_at,
      encode(sha256(convert_to(v_token,'UTF8')),'hex'), (select auth.uid()));
  return v_token;
end $$;

create function public.revoke_invitation(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  select organisation_id into v_org from public.invitations where id = p_id;
  if v_org is null or not app.can(v_org,'member.manage') then raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.invitations set revoked_at = now() where id = p_id and accepted_at is null and revoked_at is null;
end $$;

-- What an invited person sees before signing in. The token is the proof; anything else returns nothing.
create function public.preview_invitation(p_token text) returns table (organisation_name text, role_name text, email text)
language sql stable security definer set search_path = '' as $$
  select o.name, r.name, i.email from public.invitations i
    join public.organisations o on o.id = i.organisation_id join public.roles r on r.id = i.role_id
  where i.token_hash = encode(sha256(convert_to(p_token,'UTF8')),'hex') and i.accepted_at is null and i.revoked_at is null and i.expires_at > now();
$$;

-- ---------------------------------------------------------------------------------- Paddle billing
alter table public.subscriptions add column cancels_at timestamptz, add column last_billing_event_at timestamptz;

create table public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict,
  paddle_transaction_id text not null unique,
  status text not null check (status in ('completed','payment_failed')),
  amount_minor bigint not null, -- in the currency's smallest unit, as Paddle sends it
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  invoice_number text,
  occurred_at timestamptz not null
);
create index subscription_payments_org_idx on public.subscription_payments (organisation_id, occurred_at desc);
create trigger audit after insert or update or delete on public.subscription_payments for each row execute function app.audit_row();
alter table public.subscription_payments enable row level security;
revoke all on public.subscription_payments from anon, authenticated;
grant select on public.subscription_payments to authenticated;
create policy read on public.subscription_payments for select to authenticated using (app.can(organisation_id,'billing.read'));

create table app.billing_events (
  event_id text primary key, event_type text not null, organisation_id uuid, outcome text not null,
  occurred_at timestamptz not null, received_at timestamptz not null default now()
);
alter table app.billing_events enable row level security;

-- Called only by the webhook, after it has checked Paddle's signature. Safe to repeat and safe out of order.
create function public.apply_billing_event(p_event_id text, p_event_type text, p_occurred_at timestamptz, p_org uuid,
  p_subscription_id text, p_subscription jsonb default null, p_payment jsonb default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_org uuid; s public.subscriptions; v_plan text; v_status text; v_outcome text := 'applied';
begin
  insert into app.billing_events (event_id, event_type, outcome, occurred_at) values (p_event_id, p_event_type, 'pending', p_occurred_at)
    on conflict do nothing;
  if not found then return 'duplicate'; end if;
  -- A subscription we already know decides the organisation. Otherwise use the signed reference from checkout.
  select organisation_id into v_org from public.subscriptions where paddle_subscription_id = p_subscription_id;
  v_org := coalesce(v_org, p_org);
  select * into s from public.subscriptions where organisation_id = v_org for update;
  if not found then
    v_outcome := 'unmatched';
  else
    if p_payment is not null then
      insert into public.subscription_payments as sp (organisation_id, paddle_transaction_id, status, amount_minor, currency, invoice_number, occurred_at)
        values (v_org, p_payment ->> 'id', p_payment ->> 'status', (p_payment ->> 'amount')::bigint, p_payment ->> 'currency', p_payment ->> 'invoice_number', p_occurred_at)
      on conflict (paddle_transaction_id) do update set status = excluded.status, amount_minor = excluded.amount_minor,
        invoice_number = excluded.invoice_number, occurred_at = excluded.occurred_at where sp.occurred_at <= excluded.occurred_at;
    end if;
    if p_subscription is not null then
      if s.paddle_subscription_id is distinct from p_subscription_id and s.paddle_subscription_id is not null and s.status <> 'canceled' then
        v_outcome := 'ignored: another subscription is in use';
      elsif s.last_billing_event_at > p_occurred_at then
        v_outcome := 'ignored: older than the current state';
      else
        v_plan := p_subscription ->> 'plan'; v_status := p_subscription ->> 'status';
        update public.subscriptions set plan = v_plan, status = v_status,
          features = app.plan_features(v_plan),
          max_facilities = (p_subscription ->> 'facilities')::int,
          max_residents_per_facility = case v_plan when 'essentials' then 6 when 'professional' then 8 else 100000 end,
          current_period_end = (p_subscription ->> 'period_end')::timestamptz,
          cancels_at = (p_subscription ->> 'cancels_at')::timestamptz,
          past_due_since = case when v_status = 'past_due' then coalesce(past_due_since, p_occurred_at) end,
          trial_ends_at = case when v_status = 'trialing' then (p_subscription ->> 'period_end')::timestamptz end,
          paddle_customer_id = p_subscription ->> 'customer_id', paddle_subscription_id = p_subscription_id,
          last_billing_event_at = p_occurred_at
        where organisation_id = v_org;
      end if;
    end if;
  end if;
  update app.billing_events set organisation_id = v_org, outcome = v_outcome where event_id = p_event_id;
  return v_outcome;
end $$;

-- ------------------------------------------------------------------------------- trial reminders
create table app.trial_reminders (
  organisation_id uuid not null references public.organisations on delete restrict,
  day int not null, claimed_at timestamptz not null default now(), primary key (organisation_id, day)
);
alter table app.trial_reminders enable row level security;

-- Days 23, 27 and 30. Claiming first means two runs at once cannot email the same person twice.
create function public.claim_trial_reminders()
returns table (organisation_id uuid, organisation_name text, day int, days_left int, emails text[])
language sql security definer set search_path = '' as $$
  with due as (
    select s.organisation_id, max(d.day) as day, greatest(ceil(extract(epoch from s.trial_ends_at - now()) / 86400), 0)::int as days_left
    from public.subscriptions s join (values (23),(27),(30)) d(day) on now() >= s.trial_ends_at - interval '30 days' + make_interval(days => d.day)
    where s.status = 'trialing' and s.paddle_subscription_id is null and s.trial_ends_at > now() - interval '1 day'
    group by s.organisation_id, s.trial_ends_at
  ), claimed as (
    insert into app.trial_reminders as t (organisation_id, day) select due.organisation_id, due.day from due
    on conflict do nothing returning t.organisation_id, t.day
  )
  select c.organisation_id, o.name, c.day, due.days_left,
    array(select m.email from public.memberships m join public.roles r on r.id = m.role_id
      where m.organisation_id = c.organisation_id and m.status = 'active' and r.key = 'org_admin')
  from claimed c join due on due.organisation_id = c.organisation_id join public.organisations o on o.id = c.organisation_id
  where not o.is_demo;
$$;
create function public.release_trial_reminder(p_org uuid, p_day int) returns void language sql security definer set search_path = '' as $$
  delete from app.trial_reminders where organisation_id = p_org and day = p_day;
$$;

-- ----------------------------------------------------------------------------------------- export
create function public.record_export(p_org uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.can(p_org,'organisation.export') then raise exception 'Not allowed' using errcode = '42501'; end if;
  perform app.write_audit(p_org,'view','full_export',null,null,null);
end $$;
insert into public.permissions (key, description) values ('organisation.export','Download a full copy of the records');
insert into public.role_permissions (role_id, permission_key, scope)
  select id, 'organisation.export', 'organisation' from public.roles where key = 'org_admin' and organisation_id is null;

alter table app.sales_leads drop constraint sales_leads_kind_check;
alter table app.sales_leads add constraint sales_leads_kind_check check (kind in ('trial','demo','contact','newsletter','migration'));

-- ----------------------------------------------------------------------------------------- grants
revoke execute on function app.add_facility_settings(), app.enforce_facility_limit(), app.enforce_resident_limit(), app.plan_features(text),
  public.create_organisation(text,text,text,text,text,int,int), public.my_workspaces(), public.onboarding_state(uuid),
  public.platform_record_baa(uuid,text), public.platform_organisations(), public.revoke_invitation(uuid), public.preview_invitation(text),
  public.apply_billing_event(text,text,timestamptz,uuid,text,jsonb,jsonb), public.claim_trial_reminders(),
  public.release_trial_reminder(uuid,int), public.record_export(uuid) from public, anon, authenticated;
grant execute on function public.create_organisation(text,text,text,text,text,int,int), public.my_workspaces(), public.onboarding_state(uuid),
  public.platform_record_baa(uuid,text), public.platform_organisations(), public.revoke_invitation(uuid), public.record_export(uuid) to authenticated;
grant execute on function public.preview_invitation(text) to anon, authenticated;
grant execute on function public.apply_billing_event(text,text,timestamptz,uuid,text,jsonb,jsonb), public.claim_trial_reminders(),
  public.release_trial_reminder(uuid,int) to service_role;

-- Tell the Supabase CLI that these steps are done, so that later updates start from here.
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261222000100', 'tenancy'),
  ('20261222000200', 'access_control'),
  ('20261222000300', 'audit'),
  ('20261222000400', 'functions'),
  ('20261222000500', 'sales_leads'),
  ('20261222000600', 'onboarding_billing')
on conflict (version) do nothing;

commit;

select 'CareSync is set up' as result, count(*) as tables from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE';
