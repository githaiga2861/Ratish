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

-- ===== 20261223000700_clinical.sql =====
-- Phase 3, part one: resident profiles, progress notes, vitals, alerts and incidents.
-- Limits and rules here are starting points. A qualified RN must review them before real use.

insert into public.permissions (key, description) values
  ('note.create','Write progress notes'),
  ('vital.record','Record vitals'),
  ('clinical.review','Review alerts and set vital limits'),
  ('incident.read','View incident reports'),
  ('incident.create','Report an incident'),
  ('incident.manage','Investigate and close incidents');
insert into public.role_permissions (role_id, permission_key, scope)
select r.id, g.perm, g.scope from (
  select 'org_admin' role_key, unnest('{note.create,vital.record,clinical.review,incident.read,incident.create,incident.manage}'::text[]) perm, 'organisation' scope
  union all select k, p, 'facility' from unnest('{facility_manager,registered_nurse}'::text[]) k,
    unnest('{note.create,vital.record,clinical.review,incident.read,incident.create,incident.manage}'::text[]) p
  union all select 'med_tech', unnest('{note.create,vital.record,incident.create}'::text[]), 'facility'
  union all values ('caregiver','note.create','assigned'), ('caregiver','vital.record','assigned'), ('caregiver','incident.create','facility'), ('licensor','incident.read','facility')
) g join public.roles r on r.key = g.role_key and r.organisation_id is null;

-- ---------------------------------------------------------------------------------------- profile
alter table public.residents
  add column pronouns text, add column language text, add column religion text, add column cultural_preferences text,
  add column admission_source text, add column diet text, add column diet_texture text,
  add column code_status text not null default 'unknown' check (code_status in ('unknown','full_code','dnr','dnr_dni','comfort_care')),
  add column polst_on_file boolean not null default false,
  add column advance_directives text, add column medical_history text, add column care_instructions text;
grant insert (pronouns, language, religion, cultural_preferences, admission_source, diet, diet_texture, code_status, polst_on_file, advance_directives, medical_history, care_instructions) on public.residents to authenticated;
grant update (pronouns, language, religion, cultural_preferences, admission_source, diet, diet_texture, code_status, polst_on_file, advance_directives, medical_history, care_instructions) on public.residents to authenticated;

create function app.resident_status_rules() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_left constant text[] := '{discharged,deceased}';
begin
  if new.status = any (v_left) then
    if tg_op = 'UPDATE' and old.status = any (v_left) then
      raise exception 'This record is closed. Readmit the resident to change it' using errcode = '23514';
    end if;
    new.discharged_on := coalesce(new.discharged_on, current_date);
  else
    new.discharged_on := null;
  end if;
  return new;
end $$;
create trigger status_rules before insert or update on public.residents for each row execute function app.resident_status_rules();

-- Notes and vitals can still be finished for 3 days after someone leaves.
create function app.resident_open(p_resident uuid, p_grace int default 0) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.residents where id = p_resident
    and (status not in ('discharged','deceased') or discharged_on >= current_date - p_grace and p_grace > 0));
$$;

create table public.resident_contacts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict, resident_id uuid not null,
  name text not null check (length(btrim(name)) > 0), relationship text not null check (length(btrim(relationship)) > 0),
  phone text, email text, is_emergency boolean not null default false,
  authority text not null default 'none' check (authority in ('none','health_poa','financial_poa','full_poa','guardian')),
  removed_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key (organisation_id, resident_id) references public.residents (organisation_id, id) on delete restrict
);
create table public.resident_providers (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict, resident_id uuid not null,
  kind text not null check (kind in ('primary_care','specialist','pharmacy','case_manager','home_health','hospice','dentist','other')),
  name text not null check (length(btrim(name)) > 0), practice text, phone text, fax text, email text,
  removed_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key (organisation_id, resident_id) references public.residents (organisation_id, id) on delete restrict
);
create table public.diagnoses (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict, resident_id uuid not null,
  description text not null check (length(btrim(description)) > 0),
  icd10 text check (icd10 ~ '^[A-Z][0-9][0-9A-Z](\.[0-9A-Z]{1,4})?$'),
  removed_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key (organisation_id, resident_id) references public.residents (organisation_id, id) on delete restrict
);
create table public.allergies (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict, resident_id uuid not null,
  substance text not null check (length(btrim(substance)) > 0),
  kind text not null check (kind in ('drug','food','environmental','other')),
  severity text not null check (severity in ('unknown','mild','moderate','severe')), reaction text,
  removed_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key (organisation_id, resident_id) references public.residents (organisation_id, id) on delete restrict
);
-- "No known allergies" is a statement someone made, not an empty list.
alter table public.residents add column no_known_allergies boolean not null default false;
grant insert (no_known_allergies), update (no_known_allergies) on public.residents to authenticated;
create function app.allergy_added() returns trigger language plpgsql security definer set search_path = '' as $$
begin update public.residents set no_known_allergies = false where id = new.resident_id and no_known_allergies; return null; end $$;
create trigger clears_none_known after insert on public.allergies for each row execute function app.allergy_added();

do $$ declare t text; begin
  foreach t in array array['resident_contacts','resident_providers','diagnoses','allergies'] loop
    execute format('create index %1$s_resident_idx on public.%1$I (organisation_id, resident_id)', t);
    execute format('create trigger touch before update on public.%I for each row execute function app.touch_row()', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit_row()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy read on public.%I for select to authenticated using (app.can_for_resident(organisation_id,''resident.read'',resident_id))', t);
    execute format('create policy add on public.%I for insert to authenticated with check (app.can_for_resident(organisation_id,''resident.update'',resident_id) and app.org_writable(organisation_id) and app.resident_open(resident_id))', t);
    execute format('create policy change on public.%I for update to authenticated using (app.can_for_resident(organisation_id,''resident.update'',resident_id) and app.org_writable(organisation_id) and app.resident_open(resident_id)) with check (app.can_for_resident(organisation_id,''resident.update'',resident_id))', t);
    execute format('grant update (removed_at) on public.%I to authenticated', t);
  end loop;
end $$;
grant insert (organisation_id, resident_id, name, relationship, phone, email, is_emergency, authority) on public.resident_contacts to authenticated;
grant insert (organisation_id, resident_id, kind, name, practice, phone, fax, email) on public.resident_providers to authenticated;
grant insert (organisation_id, resident_id, description, icd10) on public.diagnoses to authenticated;
grant insert (organisation_id, resident_id, substance, kind, severity, reaction) on public.allergies to authenticated;

-- ---------------------------------------------------------------------------------- shifts, authors
create function app.shift_at(p_facility uuid, p_at timestamptz, p_shift text default null, out shift text, out shift_date date)
language plpgsql stable security definer set search_path = '' as $$
declare s public.facility_settings; v_local timestamp;
begin
  select p_at at time zone f.timezone into v_local from public.facilities f where f.id = p_facility;
  select * into s from public.facility_settings where facility_id = p_facility;
  shift := coalesce(p_shift, case
    when v_local::time >= s.night_start or v_local::time < s.day_start then 'night'
    when s.evening_start is not null and v_local::time >= s.evening_start then 'evening' else 'day' end);
  -- A night shift belongs to the day it started.
  shift_date := v_local::date - case when shift = 'night' and v_local::time < s.day_start then 1 else 0 end;
end $$;

create function app.author_name(p_org uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.display_name || ', ' || r.name from public.memberships m join public.roles r on r.id = m.role_id
  where m.organisation_id = p_org and m.user_id = (select auth.uid());
$$;

-- ----------------------------------------------------------------------------------------- notes
create table public.progress_notes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict,
  facility_id uuid not null, resident_id uuid not null,
  occurred_at timestamptz not null default now(),
  shift text not null check (shift in ('day','evening','night')), shift_date date not null,
  flag text not null default 'routine' check (flag in ('routine','concern','critical')),
  body text not null check (length(btrim(body)) between 1 and 10000),
  amends_id uuid, amendment_reason text,
  author_id uuid, author_name text not null,
  content_hash text not null, -- fingerprint of what was signed
  created_at timestamptz not null default now(), -- also the signing time
  unique (organisation_id, id),
  foreign key (organisation_id, facility_id) references public.facilities (organisation_id, id) on delete restrict,
  foreign key (organisation_id, resident_id) references public.residents (organisation_id, id) on delete restrict,
  foreign key (organisation_id, amends_id) references public.progress_notes (organisation_id, id) on delete restrict,
  check ((amends_id is null) = (amendment_reason is null))
);
create index progress_notes_resident_idx on public.progress_notes (organisation_id, resident_id, occurred_at desc);
create index progress_notes_shift_idx on public.progress_notes (organisation_id, facility_id, shift_date);
create index progress_notes_amends_idx on public.progress_notes (amends_id) where amends_id is not null;

create function app.sign_note() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_original public.progress_notes;
begin
  select facility_id into new.facility_id from public.residents where id = new.resident_id and organisation_id = new.organisation_id;
  if not found then raise exception 'Resident not found' using errcode = '23514'; end if;
  if new.amends_id is not null then
    select * into v_original from public.progress_notes where id = new.amends_id and resident_id = new.resident_id;
    if not found or v_original.amends_id is not null then raise exception 'Amend the original note' using errcode = '23514'; end if;
    if length(btrim(new.amendment_reason)) < 3 then raise exception 'Give a reason for the amendment' using errcode = '23514'; end if;
    new.occurred_at := v_original.occurred_at; new.shift := v_original.shift; new.shift_date := v_original.shift_date;
    new.facility_id := v_original.facility_id;
  else
    if new.occurred_at > now() + interval '5 minutes' then raise exception 'A note cannot be dated in the future' using errcode = '23514'; end if;
    if not app.resident_open(new.resident_id, 3) then raise exception 'This record is closed' using errcode = '23514'; end if;
    select s.shift, s.shift_date into new.shift, new.shift_date from app.shift_at(new.facility_id, new.occurred_at, new.shift) s;
  end if;
  if (select auth.uid()) is not null then new.author_id := (select auth.uid()); new.author_name := app.author_name(new.organisation_id); end if;
  new.created_at := now();
  new.content_hash := encode(sha256(convert_to(concat_ws(E'\x1f', new.id, new.resident_id, new.occurred_at at time zone 'UTC', new.shift, new.flag, new.body, new.amends_id, new.amendment_reason, new.author_id, new.created_at at time zone 'UTC'),'UTF8')),'hex');
  return new;
end $$;
create trigger sign before insert on public.progress_notes for each row execute function app.sign_note();
create function app.refuse_signed_change() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'Signed records cannot be changed. Add an amendment' using errcode = '42501'; end $$;
create trigger signed before update or delete on public.progress_notes for each row execute function app.refuse_signed_change();
create trigger audit after insert on public.progress_notes for each row execute function app.audit_row();
alter table public.progress_notes enable row level security;
revoke all on public.progress_notes from anon, authenticated;
grant select on public.progress_notes to authenticated;
grant insert (organisation_id, resident_id, occurred_at, shift, flag, body, amends_id, amendment_reason) on public.progress_notes to authenticated;
create policy read on public.progress_notes for select to authenticated using (app.can_for_resident(organisation_id,'resident.read',resident_id));
create policy add on public.progress_notes for insert to authenticated
  with check (app.can_for_resident(organisation_id,'note.create',resident_id) and app.org_writable(organisation_id));

-- ---------------------------------------------------------------------------------------- vitals
create table public.vital_types (
  key text primary key check (key ~ '^[a-z0-9_]+$'), name text not null, unit text not null, position int not null unique,
  common boolean not null default false,
  minimum numeric not null, maximum numeric not null, -- outside these the entry is a typing mistake
  low numeric, high numeric                           -- starting limits, until a nurse sets the resident's own
);
insert into public.vital_types (position, key, name, unit, common, minimum, maximum, low, high) values
  (1,'systolic','Systolic blood pressure','mmHg',true,40,300,90,160), (2,'diastolic','Diastolic blood pressure','mmHg',true,20,200,50,100),
  (3,'pulse','Pulse','bpm',true,20,250,50,110), (4,'respiration','Breathing rate','per min',true,4,70,10,24),
  (5,'temperature','Temperature','°F',true,80,112,96,100.4), (6,'oxygen','Oxygen saturation','%',true,40,100,90,null),
  (7,'glucose','Blood glucose','mg/dL',true,10,900,70,250), (8,'pain','Pain, 0 to 10','/10',true,0,10,null,6),
  (9,'weight','Weight','lb',true,40,900,null,null), (10,'height','Height','in',false,36,96,null,null),
  (11,'oxygen_flow','Oxygen flow','L/min',false,0,60,null,null), (12,'standing_systolic','Standing systolic','mmHg',false,40,300,null,null),
  (13,'standing_diastolic','Standing diastolic','mmHg',false,20,200,null,null), (14,'standing_pulse','Standing pulse','bpm',false,20,250,null,null),
  (15,'fluid_intake','Fluids taken','mL',false,0,10000,null,null), (16,'urine_output','Urine output','mL',false,0,10000,null,null),
  (17,'meal_intake','Meal eaten','%',false,0,100,null,null), (18,'bowel_movements','Bowel movements','count',false,0,30,null,null),
  (19,'stool_type','Stool type, Bristol 1 to 7','type',false,1,7,null,null), (20,'emesis','Vomiting','mL',false,0,5000,null,null),
  (21,'sleep','Sleep','hours',false,0,24,null,null), (22,'edema','Swelling grade, 0 to 4','grade',false,0,4,null,null),
  (23,'inr','INR','ratio',false,0.5,20,null,null), (24,'a1c','Hemoglobin A1c','%',false,3,20,null,null),
  (25,'ketones','Blood ketones','mmol/L',false,0,15,null,null), (26,'peak_flow','Peak flow','L/min',false,30,900,null,null),
  (27,'abdominal_girth','Abdominal girth','in',false,15,100,null,null), (28,'calf','Calf circumference','in',false,4,40,null,null),
  (29,'upper_arm','Upper arm circumference','in',false,4,40,null,null), (30,'coma_scale','Glasgow Coma Scale','/15',false,3,15,null,null),
  (31,'steps','Steps walked','steps',false,0,60000,null,null);
alter table public.vital_types enable row level security;
revoke all on public.vital_types from anon, authenticated;
grant select on public.vital_types to authenticated;
create policy read on public.vital_types for select to authenticated using (true);

create table public.vital_limits (
  organisation_id uuid not null references public.organisations on delete restrict, resident_id uuid not null,
  vital_key text not null references public.vital_types, low numeric, high numeric,
  set_by_name text not null, updated_at timestamptz not null default now(),
  primary key (resident_id, vital_key),
  foreign key (organisation_id, resident_id) references public.residents (organisation_id, id) on delete restrict,
  check (low is null or high is null or low < high)
);
create table public.vital_sets (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict, facility_id uuid not null, resident_id uuid not null,
  taken_at timestamptz not null, note text check (length(note) <= 1000),
  author_id uuid, author_name text not null, created_at timestamptz not null default now(),
  voided_at timestamptz, voided_by_name text, void_reason text,
  unique (organisation_id, id),
  foreign key (organisation_id, facility_id) references public.facilities (organisation_id, id) on delete restrict,
  foreign key (organisation_id, resident_id) references public.residents (organisation_id, id) on delete restrict,
  check ((voided_at is null) = (void_reason is null))
);
create index vital_sets_resident_idx on public.vital_sets (organisation_id, resident_id, taken_at desc);
create table public.vital_readings (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict, set_id uuid not null,
  vital_key text not null references public.vital_types, value numeric not null, out_of_range boolean not null,
  unique (set_id, vital_key),
  foreign key (organisation_id, set_id) references public.vital_sets (organisation_id, id) on delete restrict
);
create index vital_readings_org_idx on public.vital_readings (organisation_id, set_id);
create trigger audit after insert or update or delete on public.vital_limits for each row execute function app.audit_row();
create trigger audit after insert or update or delete on public.vital_sets for each row execute function app.audit_row();
create trigger audit after insert on public.vital_readings for each row execute function app.audit_row();
create trigger signed before update or delete on public.vital_readings for each row execute function app.refuse_signed_change();
do $$ declare t text; begin foreach t in array array['vital_limits','vital_sets','vital_readings'] loop
  execute format('alter table public.%I enable row level security', t);
  execute format('revoke all on public.%I from anon, authenticated', t);
  execute format('grant select on public.%I to authenticated', t);
end loop; end $$;
create policy read on public.vital_limits for select to authenticated using (app.can_for_resident(organisation_id,'resident.read',resident_id));
create policy read on public.vital_sets for select to authenticated using (app.can_for_resident(organisation_id,'resident.read',resident_id));
create policy read on public.vital_readings for select to authenticated using (exists (select 1 from public.vital_sets s where s.id = set_id)); -- filtered by the policy above

-- ------------------------------------------------------------------------------------- incidents
create table public.incidents (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict, facility_id uuid not null, resident_id uuid,
  occurred_at timestamptz not null, place text not null check (length(btrim(place)) > 0),
  kind text not null check (kind in ('fall','injury','medication_error','behavior','condition_change','missing_resident','abuse_or_neglect',
    'financial_exploitation','physical_assault','sexual_assault','death','evacuation','outbreak','property','other')),
  injury text not null check (injury in ('none','apparent','possible')),
  description text not null check (length(btrim(description)) between 10 and 10000),
  immediate_action text not null check (length(btrim(immediate_action)) between 3 and 5000), witnesses text, treatment text,
  author_id uuid, author_name text not null, created_at timestamptz not null default now(), content_hash text not null,
  status text not null default 'open' check (status in ('open','closed')),
  investigation text, root_cause text, corrective_action text, corrective_owner text, corrective_due date,
  closed_at timestamptz, closed_by_name text, updated_at timestamptz not null default now(),
  unique (organisation_id, id),
  foreign key (organisation_id, facility_id) references public.facilities (organisation_id, id) on delete restrict,
  foreign key (organisation_id, resident_id) references public.residents (organisation_id, id) on delete restrict
);
create index incidents_facility_idx on public.incidents (organisation_id, facility_id, status, occurred_at desc);
create index incidents_resident_idx on public.incidents (organisation_id, resident_id, occurred_at desc);

create function app.sign_incident() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.resident_id is not null then
    if (select auth.uid()) is not null and not app.can_for_resident(new.organisation_id,'resident.read',new.resident_id) then
      raise exception 'Resident not found' using errcode = '23514';
    end if;
    select facility_id into new.facility_id from public.residents where id = new.resident_id and organisation_id = new.organisation_id;
  end if;
  if new.occurred_at > now() + interval '5 minutes' then raise exception 'An incident cannot be dated in the future' using errcode = '23514'; end if;
  if (select auth.uid()) is not null then new.author_id := (select auth.uid()); new.author_name := app.author_name(new.organisation_id); end if;
  new.created_at := now();
  new.content_hash := encode(sha256(convert_to(concat_ws(E'\x1f', new.id, new.facility_id, new.resident_id, new.occurred_at at time zone 'UTC', new.place, new.kind, new.injury, new.description, new.immediate_action, new.witnesses, new.treatment, new.author_id, new.created_at at time zone 'UTC'),'UTF8')),'hex');
  return new;
end $$;
create trigger sign before insert on public.incidents for each row execute function app.sign_incident();
create function app.guard_incident() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'closed' then raise exception 'This incident is closed' using errcode = '42501'; end if;
  if (new.facility_id, new.resident_id, new.occurred_at, new.place, new.kind, new.injury, new.description, new.immediate_action, new.witnesses, new.treatment, new.author_id, new.author_name, new.created_at, new.content_hash)
     is distinct from (old.facility_id, old.resident_id, old.occurred_at, old.place, old.kind, old.injury, old.description, old.immediate_action, old.witnesses, old.treatment, old.author_id, old.author_name, old.created_at, old.content_hash) then
    raise exception 'The original report cannot be changed' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger guard before update on public.incidents for each row execute function app.guard_incident();
create trigger touch before update on public.incidents for each row execute function app.touch_row();
create trigger signed before delete on public.incidents for each row execute function app.refuse_signed_change();
create trigger audit after insert or update on public.incidents for each row execute function app.audit_row();
alter table public.incidents enable row level security;
revoke all on public.incidents from anon, authenticated;
grant select on public.incidents to authenticated;
grant insert (organisation_id, facility_id, resident_id, occurred_at, place, kind, injury, description, immediate_action, witnesses, treatment) on public.incidents to authenticated;
grant update (investigation, root_cause, corrective_action, corrective_owner, corrective_due) on public.incidents to authenticated;
create policy read on public.incidents for select to authenticated using (app.can(organisation_id,'incident.read',facility_id)
  or (author_id = (select auth.uid()) and app.can(organisation_id,'incident.create',facility_id)));
create policy add on public.incidents for insert to authenticated with check (app.can(organisation_id,'incident.create',facility_id) and app.org_writable(organisation_id));
create policy change on public.incidents for update to authenticated
  using (app.can(organisation_id,'incident.manage',facility_id) and app.org_writable(organisation_id)) with check (app.can(organisation_id,'incident.manage',facility_id));

-- Who must be told, and whether "not needed" is ever an acceptable answer.
-- Based on WAC 388-76-10225 and RCW 74.34.035, read December 22, 2026.
create function public.incident_requirements(p_kind text, p_has_resident boolean) returns table (party text, must_notify boolean)
language sql immutable set search_path = '' as $$
  select v.party, v.must from (values
    ('family', false, p_has_resident), ('provider', false, p_has_resident), ('case_manager', false, p_has_resident),
    ('dshs', p_kind in ('abuse_or_neglect','financial_exploitation','physical_assault','sexual_assault','missing_resident','evacuation','outbreak'), true),
    ('law_enforcement', p_kind = 'sexual_assault', p_kind in ('sexual_assault','physical_assault','abuse_or_neglect','financial_exploitation','missing_resident','death')),
    ('coroner', false, p_kind = 'death'), ('public_health', true, p_kind = 'outbreak')
  ) v(party, must, applies) where v.applies;
$$;

create table public.incident_notices (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict, incident_id uuid not null,
  party text not null check (party in ('family','provider','case_manager','dshs','law_enforcement','coroner','public_health','nurse','administrator','other')),
  outcome text not null check (outcome in ('notified','not_needed')),
  person text, method text check (method in ('phone','in_person','email','fax','online')), notified_at timestamptz, reason text,
  recorded_by_name text not null, created_at timestamptz not null default now(),
  foreign key (organisation_id, incident_id) references public.incidents (organisation_id, id) on delete restrict,
  check (case outcome when 'notified' then notified_at is not null and method is not null else length(btrim(coalesce(reason,''))) >= 3 end)
);
create index incident_notices_idx on public.incident_notices (organisation_id, incident_id);
create function app.check_notice() returns trigger language plpgsql security definer set search_path = '' as $$
declare i public.incidents;
begin
  select * into i from public.incidents where id = new.incident_id and organisation_id = new.organisation_id;
  if not found then raise exception 'Incident not found' using errcode = '23514'; end if;
  if i.status = 'closed' then raise exception 'This incident is closed' using errcode = '42501'; end if;
  if new.outcome = 'not_needed' and exists (select 1 from public.incident_requirements(i.kind, i.resident_id is not null) r where r.party = new.party and r.must_notify) then
    raise exception 'This notification is required for this kind of incident' using errcode = '23514';
  end if;
  if new.notified_at > now() + interval '5 minutes' then raise exception 'The notification time is in the future' using errcode = '23514'; end if;
  if (select auth.uid()) is not null then new.recorded_by_name := app.author_name(new.organisation_id); end if;
  return new;
end $$;
create trigger check_notice before insert on public.incident_notices for each row execute function app.check_notice();
create trigger signed before update or delete on public.incident_notices for each row execute function app.refuse_signed_change();
create trigger audit after insert on public.incident_notices for each row execute function app.audit_row();
alter table public.incident_notices enable row level security;
revoke all on public.incident_notices from anon, authenticated;
grant select on public.incident_notices to authenticated;
grant insert (organisation_id, incident_id, party, outcome, person, method, notified_at, reason) on public.incident_notices to authenticated;
create policy read on public.incident_notices for select to authenticated using (exists (select 1 from public.incidents i where i.id = incident_id));
create policy add on public.incident_notices for insert to authenticated
  with check (exists (select 1 from public.incidents i where i.id = incident_id and app.can(i.organisation_id,'incident.create',i.facility_id)) and app.org_writable(organisation_id));

-- ---------------------------------------------------------------------------------------- alerts
create table public.clinical_alerts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations on delete restrict, facility_id uuid not null, resident_id uuid,
  severity text not null check (severity in ('warning','critical')), summary text not null,
  note_id uuid references public.progress_notes on delete restrict, vital_set_id uuid references public.vital_sets on delete restrict,
  incident_id uuid references public.incidents on delete restrict,
  status text not null default 'open' check (status in ('open','acknowledged','resolved')),
  acknowledged_at timestamptz, acknowledged_by_name text, follow_up text, resolved_at timestamptz, resolved_by_name text,
  created_at timestamptz not null default now(),
  foreign key (organisation_id, facility_id) references public.facilities (organisation_id, id) on delete restrict,
  foreign key (organisation_id, resident_id) references public.residents (organisation_id, id) on delete restrict,
  check (num_nonnulls(note_id, vital_set_id, incident_id) = 1),
  check (status <> 'resolved' or (resolved_at is not null and length(btrim(follow_up)) >= 3))
);
create index clinical_alerts_open_idx on public.clinical_alerts (organisation_id, facility_id, created_at desc) where status <> 'resolved';
create index clinical_alerts_resident_idx on public.clinical_alerts (organisation_id, resident_id);
create trigger audit after insert or update or delete on public.clinical_alerts for each row execute function app.audit_row();
alter table public.clinical_alerts enable row level security;
revoke all on public.clinical_alerts from anon, authenticated;
grant select on public.clinical_alerts to authenticated;
create policy read on public.clinical_alerts for select to authenticated using (app.can(organisation_id,'clinical.review',facility_id));

create function app.alert_for_note() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.flag = 'critical' then
    insert into public.clinical_alerts (organisation_id, facility_id, resident_id, severity, summary, note_id)
      values (new.organisation_id, new.facility_id, new.resident_id, 'critical', 'Critical progress note', new.id);
  end if;
  return null;
end $$;
create trigger alert after insert on public.progress_notes for each row execute function app.alert_for_note();
create function app.alert_for_incident() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.clinical_alerts (organisation_id, facility_id, resident_id, severity, summary, incident_id)
    values (new.organisation_id, new.facility_id, new.resident_id,
      case when new.kind in ('missing_resident','abuse_or_neglect','financial_exploitation','physical_assault','sexual_assault','death','evacuation','outbreak') or new.injury <> 'none' then 'critical' else 'warning' end,
      'Incident reported: ' || replace(new.kind, '_', ' '), new.id);
  return null;
end $$;
create trigger alert after insert on public.incidents for each row execute function app.alert_for_incident();

-- ------------------------------------------------------------------------------------ operations
create function public.record_vitals(p_resident uuid, p_taken_at timestamptz, p_readings jsonb, p_note text default null)
returns text[] language plpgsql security definer set search_path = '' as $$
declare r public.residents; v_set uuid; k text; v numeric; t public.vital_types; v_low numeric; v_high numeric; v_out boolean; v_alerts text[] := '{}'; v_past numeric;
begin
  select * into r from public.residents where id = p_resident;
  if not found or not app.can(r.organisation_id,'vital.record',r.facility_id,r.id) or not app.org_writable(r.organisation_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not app.resident_open(r.id, 3) then raise exception 'This record is closed' using errcode = '23514'; end if;
  if p_taken_at > now() + interval '5 minutes' then raise exception 'Vitals cannot be dated in the future' using errcode = '23514'; end if;
  if p_readings is null or p_readings = '{}' then raise exception 'Enter at least one reading' using errcode = '23514'; end if;
  if (p_readings ? 'systolic') <> (p_readings ? 'diastolic') then raise exception 'Enter both blood pressure numbers' using errcode = '23514'; end if;
  if (p_readings ->> 'systolic')::numeric <= (p_readings ->> 'diastolic')::numeric then raise exception 'The first blood pressure number should be the higher one' using errcode = '23514'; end if;
  insert into public.vital_sets (organisation_id, facility_id, resident_id, taken_at, note, author_id, author_name)
    values (r.organisation_id, r.facility_id, r.id, p_taken_at, nullif(btrim(p_note),''), (select auth.uid()), app.author_name(r.organisation_id)) returning id into v_set;
  for k, v in select e.key, e.value::numeric from jsonb_each_text(p_readings) e left join public.vital_types x on x.key = e.key order by x.position loop
    select * into t from public.vital_types where key = k;
    if not found then raise exception 'Unknown vital' using errcode = '23514'; end if;
    if v not between t.minimum and t.maximum then
      raise exception '% of % is not possible. Check for a typing mistake', t.name, trim_scale(v) using errcode = '23514';
    end if;
    -- The resident's own limits replace the starting limits completely.
    select l.low, l.high into v_low, v_high from public.vital_limits l where l.resident_id = r.id and l.vital_key = k;
    if not found then v_low := t.low; v_high := t.high; end if;
    v_out := coalesce(v < v_low, false) or coalesce(v > v_high, false);
    if v < v_low then v_alerts := v_alerts || format('%s %s %s, below %s', t.name, trim_scale(v), t.unit, trim_scale(v_low)); end if;
    if v > v_high then v_alerts := v_alerts || format('%s %s %s, above %s', t.name, trim_scale(v), t.unit, trim_scale(v_high)); end if;
    if k = 'weight' then
      select x.value into v_past from public.vital_readings x join public.vital_sets s on s.id = x.set_id
        where s.resident_id = r.id and x.vital_key = 'weight' and s.voided_at is null and s.id <> v_set
          and s.taken_at between p_taken_at - interval '30 days' and p_taken_at order by abs(x.value - v) desc limit 1;
      if abs(v - v_past) >= v_past * 0.05 then
        v_out := true;
        v_alerts := v_alerts || format('Weight changed from %s to %s lb within 30 days', trim_scale(v_past), trim_scale(v));
      end if;
    end if;
    insert into public.vital_readings (organisation_id, set_id, vital_key, value, out_of_range) values (r.organisation_id, v_set, k, v, v_out);
  end loop;
  if cardinality(v_alerts) > 0 then
    insert into public.clinical_alerts (organisation_id, facility_id, resident_id, severity, summary, vital_set_id)
      values (r.organisation_id, r.facility_id, r.id, 'warning', array_to_string(v_alerts, '. '), v_set);
  end if;
  return v_alerts;
end $$;

create function public.void_vitals(p_set uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare s public.vital_sets;
begin
  select * into s from public.vital_sets where id = p_set for update;
  if not found or not app.org_writable(s.organisation_id) or not (app.can_for_resident(s.organisation_id,'clinical.review',s.resident_id)
      or (s.author_id = (select auth.uid()) and app.can_for_resident(s.organisation_id,'vital.record',s.resident_id))) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if s.voided_at is not null then raise exception 'Already marked as a mistake' using errcode = '23514'; end if;
  if length(btrim(coalesce(p_reason,''))) < 3 then raise exception 'Give a reason' using errcode = '23514'; end if;
  update public.vital_sets set voided_at = now(), void_reason = btrim(p_reason), voided_by_name = app.author_name(s.organisation_id) where id = p_set;
  update public.clinical_alerts set status = 'resolved', resolved_at = now(), resolved_by_name = app.author_name(s.organisation_id),
    follow_up = 'Readings were marked as entered by mistake: ' || btrim(p_reason) where vital_set_id = p_set and status <> 'resolved';
end $$;

create function public.set_vital_limit(p_resident uuid, p_key text, p_low numeric, p_high numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.residents; t public.vital_types;
begin
  select * into r from public.residents where id = p_resident;
  if not found or not app.can(r.organisation_id,'clinical.review',r.facility_id,r.id) or not app.org_writable(r.organisation_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into t from public.vital_types where key = p_key;
  if not found or p_low not between t.minimum and t.maximum or p_high not between t.minimum and t.maximum or p_low >= p_high then
    raise exception 'Those limits are not possible for this vital' using errcode = '23514';
  end if;
  insert into public.vital_limits as l (organisation_id, resident_id, vital_key, low, high, set_by_name)
    values (r.organisation_id, r.id, p_key, p_low, p_high, app.author_name(r.organisation_id))
  on conflict (resident_id, vital_key) do update set low = excluded.low, high = excluded.high, set_by_name = excluded.set_by_name, updated_at = now();
end $$;

create function public.acknowledge_alert(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare a public.clinical_alerts;
begin
  select * into a from public.clinical_alerts where id = p_id for update;
  if not found or not app.can(a.organisation_id,'clinical.review',a.facility_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if a.status = 'open' then update public.clinical_alerts set status = 'acknowledged', acknowledged_at = now(), acknowledged_by_name = app.author_name(a.organisation_id) where id = p_id; end if;
end $$;
create function public.resolve_alert(p_id uuid, p_follow_up text) returns void language plpgsql security definer set search_path = '' as $$
declare a public.clinical_alerts; v_name text;
begin
  select * into a from public.clinical_alerts where id = p_id for update;
  if not found or not app.can(a.organisation_id,'clinical.review',a.facility_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if a.status = 'resolved' then raise exception 'This alert already has a follow-up' using errcode = '23514'; end if;
  if length(btrim(coalesce(p_follow_up,''))) < 3 then raise exception 'Write what was done' using errcode = '23514'; end if;
  v_name := app.author_name(a.organisation_id);
  update public.clinical_alerts set status = 'resolved', follow_up = btrim(p_follow_up), resolved_at = now(), resolved_by_name = v_name,
    acknowledged_at = coalesce(acknowledged_at, now()), acknowledged_by_name = coalesce(acknowledged_by_name, v_name) where id = p_id;
end $$;

create function public.close_incident(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare i public.incidents; v_missing text;
begin
  select * into i from public.incidents where id = p_id for update;
  if not found or not app.can(i.organisation_id,'incident.manage',i.facility_id) or not app.org_writable(i.organisation_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if i.status = 'closed' then raise exception 'This incident is closed' using errcode = '23514'; end if;
  select string_agg(replace(r.party,'_',' '), ', ') into v_missing from public.incident_requirements(i.kind, i.resident_id is not null) r
    where not exists (select 1 from public.incident_notices n where n.incident_id = i.id and n.party = r.party and (n.outcome = 'notified' or not r.must_notify));
  if v_missing is not null then raise exception 'Record these notifications first: %', v_missing using errcode = '23514'; end if;
  if length(btrim(coalesce(i.investigation,''))) < 3 or length(btrim(coalesce(i.corrective_action,''))) < 3 then
    raise exception 'Write the investigation and the corrective action first' using errcode = '23514';
  end if;
  update public.incidents set status = 'closed', closed_at = now(), closed_by_name = app.author_name(i.organisation_id) where id = p_id;
end $$;

-- One resident's notes, vitals and incidents in time order. Runs with the reader's own rights.
create function public.resident_timeline(p_resident uuid, p_before timestamptz default 'infinity', p_kind text default null)
returns table (kind text, id uuid, at timestamptz, author text, created_at timestamptz, data jsonb)
language sql stable security invoker set search_path = '' as $$
  select * from (
    select 'note', n.id, n.occurred_at, n.author_name, n.created_at, jsonb_build_object('flag',n.flag,'shift',n.shift,'body',n.body,'amendments',
      (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'body',a.body,'flag',a.flag,'reason',a.amendment_reason,'author',a.author_name,'at',a.created_at) order by a.created_at),'[]') from public.progress_notes a where a.amends_id = n.id))
      from public.progress_notes n where n.resident_id = p_resident and n.amends_id is null and n.occurred_at < p_before and coalesce(p_kind,'note') = 'note'
    union all
    select 'vitals', s.id, s.taken_at, s.author_name, s.created_at, jsonb_build_object('note',s.note,'void_reason',s.void_reason,'voided_by',s.voided_by_name,'author_id',s.author_id,'readings',
      (select jsonb_agg(jsonb_build_object('key',t.key,'name',t.name,'unit',t.unit,'value',v.value,'out',v.out_of_range) order by t.position) from public.vital_readings v join public.vital_types t on t.key = v.vital_key where v.set_id = s.id))
      from public.vital_sets s where s.resident_id = p_resident and s.taken_at < p_before and coalesce(p_kind,'vitals') = 'vitals'
    union all
    select 'incident', i.id, i.occurred_at, i.author_name, i.created_at, jsonb_build_object('kind',i.kind,'status',i.status,'description',i.description)
      from public.incidents i where i.resident_id = p_resident and i.occurred_at < p_before and coalesce(p_kind,'incident') = 'incident'
  ) x(kind, id, at, author, created_at, data) order by x.at desc, x.id limit 51;
$$;

-- Reminders only. Nothing is ever blocked because a note is missing.
create function public.notes_expected(p_org uuid) returns table (resident_id uuid, resident_name text, facility_name text, shift text)
language sql stable security invoker set search_path = '' as $$
  select r.id, coalesce(r.preferred_name, r.first_name) || ' ' || r.last_name, f.name, s.shift
  from public.residents r join public.facilities f on f.id = r.facility_id join public.organisations o on o.id = r.organisation_id
  cross join lateral app.shift_at(f.id, now()) s
  where r.organisation_id = p_org and r.status = 'active' and app.can(p_org,'note.create',r.facility_id,r.id)
    and not exists (select 1 from public.progress_notes n where n.resident_id = r.id and n.amends_id is null and n.shift_date = s.shift_date
      and (o.note_expectation = 'per_day' or n.shift = s.shift))
  order by f.name, 2;
$$;

-- Work addresses of those who review alerts, so the app can tell them something is waiting. Never sent to the browser.
create function public.reviewer_emails(p_org uuid, p_facility uuid) returns table (email text)
language sql stable security definer set search_path = '' as $$
  select distinct m.email from public.memberships m join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = 'clinical.review'
  where m.organisation_id = p_org and m.status = 'active' and (m.expires_at is null or m.expires_at > now()) and m.user_id <> (select auth.uid())
    and (rp.scope = 'organisation' or m.all_facilities or p_facility = any (m.facility_ids)) and app.can(p_org,'facility.read',p_facility);
$$;

revoke execute on function app.resident_status_rules(), app.resident_open(uuid,int), app.allergy_added(), app.shift_at(uuid,timestamptz,text), app.author_name(uuid),
  app.sign_note(), app.refuse_signed_change(), app.sign_incident(), app.guard_incident(), app.check_notice(), app.alert_for_note(), app.alert_for_incident(),
  public.incident_requirements(text,boolean), public.record_vitals(uuid,timestamptz,jsonb,text), public.void_vitals(uuid,text), public.set_vital_limit(uuid,text,numeric,numeric),
  public.acknowledge_alert(uuid), public.resolve_alert(uuid,text), public.close_incident(uuid), public.resident_timeline(uuid,timestamptz,text),
  public.notes_expected(uuid), public.reviewer_emails(uuid,uuid) from public, anon, authenticated;
grant execute on function app.resident_open(uuid,int), app.shift_at(uuid,timestamptz,text),
  public.incident_requirements(text,boolean), public.record_vitals(uuid,timestamptz,jsonb,text), public.void_vitals(uuid,text), public.set_vital_limit(uuid,text,numeric,numeric),
  public.acknowledge_alert(uuid), public.resolve_alert(uuid,text), public.close_incident(uuid), public.resident_timeline(uuid,timestamptz,text),
  public.notes_expected(uuid), public.reviewer_emails(uuid,uuid) to authenticated;

-- ===== 20261224000800_care_and_medications.sql =====
-- Care plans, assessments, tasks, documents, wounds, behavior, medications and nurse delegation.
-- Medication and delegation rules must be reviewed by a qualified RN before real use.

-- Shared shape and shared protection, so that every table below is guarded the same way.
create table app.base (
  id uuid primary key default gen_random_uuid(), organisation_id uuid not null,
  author_id uuid, author_name text not null default '', created_at timestamptz not null default now()
);
alter table app.base enable row level security;

create function app.can_for_member(p_org uuid, p_permission text, p_member uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can(p_org, p_permission) or exists (select 1 from public.memberships m, unnest(m.facility_ids) f
    where m.id = p_member and m.organisation_id = p_org and app.can(p_org, p_permission, f));
$$;
create function app.member_id(p_org uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select m.id from public.memberships m where m.organisation_id = p_org and m.user_id = (select auth.uid()) and app.is_member(p_org);
$$;
-- True when the person's role has the permission at any scope. Always combine it with a check on the place.
create function app.holds(p_org uuid, p_permission text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m join public.role_permissions rp on rp.role_id = m.role_id and rp.permission_key = p_permission where m.id = app.member_id(p_org));
$$;
create function app.stamp() returns trigger language plpgsql security definer set search_path = '' as $$
declare j jsonb := '{}'; n jsonb := to_jsonb(new); v_facility uuid;
begin
  if (select auth.uid()) is not null then
    j := jsonb_build_object('author_id', (select auth.uid()), 'author_name', coalesce(app.author_name(new.organisation_id), 'Unknown'), 'created_at', now());
  end if;
  if n ->> 'resident_id' is not null and n ? 'facility_id' then
    select facility_id into v_facility from public.residents where id = (n ->> 'resident_id')::uuid and organisation_id = new.organisation_id;
    if not found then raise exception 'Resident not found' using errcode = '23514'; end if;
    j := j || jsonb_build_object('facility_id', v_facility);
  end if;
  return jsonb_populate_record(new, j);
end $$;

-- p_by: resident, facility, member or org. A null write permission means "only through functions".
-- Without p_update the rows are permanent: signed when saved, never changed.
create procedure app.protect(p_table text, p_by text, p_read text, p_write text, p_insert text default null, p_update text default null)
language plpgsql set search_path = '' as $$
declare c text; r text; w text; k text;
begin
  k := case p_by when 'resident' then 'resident_id' when 'facility' then 'facility_id' when 'member' then 'membership_id' end;
  c := case p_by when 'resident' then 'app.can_for_resident(organisation_id,%L,resident_id)' when 'facility' then 'app.can(organisation_id,%L,facility_id)'
    when 'member' then 'app.can_for_member(organisation_id,%L,membership_id)' else 'app.can(organisation_id,%L)' end;
  r := case when p_read like '(%' then p_read else format(c, p_read) end;
  w := case when p_write like '(%' then p_write else format(c, p_write) end;
  execute format('alter table public.%I add foreign key (organisation_id) references public.organisations on delete restrict, add unique (organisation_id, id)', p_table);
  if exists (select 1 from pg_catalog.pg_attribute where attrelid = format('public.%I', p_table)::regclass and attname = 'resident_id') then
    execute format('alter table public.%I add foreign key (organisation_id, resident_id) references public.residents (organisation_id, id) on delete restrict', p_table); end if;
  if exists (select 1 from pg_catalog.pg_attribute where attrelid = format('public.%I', p_table)::regclass and attname = 'facility_id') then
    execute format('alter table public.%I add foreign key (organisation_id, facility_id) references public.facilities (organisation_id, id) on delete restrict', p_table); end if;
  if exists (select 1 from pg_catalog.pg_attribute where attrelid = format('public.%I', p_table)::regclass and attname = 'membership_id') then
    execute format('alter table public.%I add foreign key (organisation_id, membership_id) references public.memberships (organisation_id, id) on delete restrict', p_table); end if;
  execute format('create index on public.%I (organisation_id%s, created_at desc)', p_table, coalesce(', ' || k, ''));
  execute format('create trigger a_stamp before insert on public.%I for each row execute function app.stamp()', p_table);
  execute format('create trigger audit after insert or update or delete on public.%I for each row execute function app.audit_row()', p_table);
  execute format('create trigger touch before update on public.%I for each row execute function app.touch_row()', p_table);
  if p_write is not null and p_update is null then
    execute format('create trigger signed before update or delete on public.%I for each row execute function app.refuse_signed_change()', p_table); end if;
  execute format('alter table public.%I enable row level security', p_table);
  execute format('revoke all on public.%I from anon, authenticated', p_table);
  execute format('grant select on public.%I to authenticated', p_table);
  execute format('create policy read on public.%I for select to authenticated using (%s)', p_table, r);
  if p_insert is not null then
    execute format('grant insert (organisation_id, %s) on public.%I to authenticated', p_insert, p_table);
    execute format('create policy add on public.%I for insert to authenticated with check (%s and app.org_writable(organisation_id)%s)', p_table, w,
      case when p_by = 'resident' then ' and app.resident_open(resident_id, 3)' else '' end);
  end if;
  if p_update is not null then
    execute format('grant update (%s) on public.%I to authenticated', p_update, p_table);
    execute format('create policy change on public.%I for update to authenticated using (%s and app.org_writable(organisation_id)) with check (%s)', p_table, w, w);
  end if;
end $$;

create procedure app.allow(p_permission text, p_description text, p_roles jsonb) language plpgsql set search_path = '' as $$
begin
  insert into public.permissions (key, description) values (p_permission, p_description);
  insert into public.role_permissions (role_id, permission_key, scope)
    select r.id, p_permission, x.value from jsonb_each_text(p_roles) x join public.roles r on r.key = x.key and r.organisation_id is null;
end $$;
create function app.need(p_ok boolean, p_message text default 'Not allowed') returns void language plpgsql immutable set search_path = '' as $$
begin if p_ok is not true then raise exception '%', p_message using errcode = case p_message when 'Not allowed' then '42501' else '23514' end; end if; end $$;

-- Opens public functions to signed-in people. Each function checks who is asking.
create procedure app.expose(variadic p_names text[]) language plpgsql set search_path = '' as $$
declare f regprocedure; n text;
begin
  foreach n in array p_names loop
    select p.oid::regprocedure into strict f from pg_catalog.pg_proc p where p.proname = n and p.pronamespace = 'public'::regnamespace;
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
grant execute on function app.can_for_member(uuid,text,uuid), app.member_id(uuid), app.holds(uuid,text) to authenticated;

call app.allow('care.plan','Write assessments and care plans','{"org_admin":"organisation","facility_manager":"facility","registered_nurse":"facility"}');
call app.allow('task.manage','Create and change tasks','{"org_admin":"organisation","facility_manager":"facility","registered_nurse":"facility"}');
call app.allow('task.complete','Complete tasks','{"org_admin":"organisation","facility_manager":"facility","registered_nurse":"facility","med_tech":"facility","caregiver":"assigned"}');
call app.allow('document.manage','Add and remove documents','{"org_admin":"organisation","facility_manager":"facility","registered_nurse":"facility"}');
call app.allow('med.order','Enter and change medication orders','{"org_admin":"organisation","facility_manager":"facility","registered_nurse":"facility"}');
call app.allow('med.verify','Verify medication orders','{"org_admin":"organisation","registered_nurse":"facility"}');
call app.allow('med.administer','Chart medications','{"facility_manager":"facility","registered_nurse":"facility","med_tech":"facility","caregiver":"assigned","org_admin":"organisation"}');
call app.allow('delegation.read','View nurse delegation','{"org_admin":"organisation","facility_manager":"facility","registered_nurse":"facility","licensor":"facility"}');
call app.allow('delegation.manage','Delegate, supervise and rescind','{"registered_nurse":"facility"}'); -- nurses only, not administrators

-- ------------------------------------------------------------------------------- where people were
create table public.resident_stays (like app.base including all, resident_id uuid not null, facility_id uuid not null, status text not null, from_at timestamptz not null, to_at timestamptz);
create unique index resident_stays_open on public.resident_stays (resident_id) where to_at is null;
call app.protect('resident_stays','resident','resident.read',null);
insert into public.resident_stays (organisation_id, resident_id, facility_id, status, from_at, author_name)
  select r.organisation_id, r.id, r.facility_id, r.status, coalesce(r.admitted_on::timestamp at time zone f.timezone, r.created_at), 'System' from public.residents r join public.facilities f on f.id = r.facility_id;
create function app.track_stay() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.status = old.status and new.facility_id = old.facility_id then return null; end if;
    update public.resident_stays set to_at = now() where resident_id = new.id and to_at is null;
  end if;
  insert into public.resident_stays (organisation_id, resident_id, facility_id, status, from_at, author_name)
    select new.organisation_id, new.id, new.facility_id, new.status, case when tg_op = 'INSERT' and new.admitted_on is not null then new.admitted_on::timestamp at time zone f.timezone else now() end, 'System'
    from public.facilities f where f.id = new.facility_id;
  return null;
end $$;
create trigger track_stay after insert or update on public.residents for each row execute function app.track_stay();

-- ------------------------------------------------------------------------- assessments, care plans
create table public.assessments (like app.base including all, resident_id uuid not null, facility_id uuid not null,
  kind text not null check (kind in ('admission','falls','skin','pain','cognition','nutrition','significant_change')),
  risk text not null check (risk in ('low','moderate','high')), answers jsonb not null check (jsonb_typeof(answers) = 'object' and pg_column_size(answers) < 20000),
  summary text not null check (length(btrim(summary)) >= 3), next_due date);
call app.protect('assessments','resident','resident.read','care.plan','resident_id, kind, risk, answers, summary, next_due');

create table public.care_plans (like app.base including all, resident_id uuid not null, facility_id uuid not null, version int not null,
  status text not null default 'draft' check (status in ('draft','active','superseded')), review_due date,
  activated_at timestamptz, activated_by_name text, superseded_at timestamptz, content_hash text, unique (resident_id, version));
create unique index care_plans_one_draft on public.care_plans (resident_id) where status = 'draft';
create unique index care_plans_one_active on public.care_plans (resident_id) where status = 'active';
call app.protect('care_plans','resident','resident.read',null);
create table public.care_plan_items (like app.base including all, plan_id uuid not null references public.care_plans on delete restrict, resident_id uuid not null,
  section text not null check (section in ('bathing','dressing','eating','toileting','mobility','transfers','hygiene','medication','nutrition','behavior','cognition','communication','sleep','activities','safety','other')),
  strengths text, need text not null check (length(btrim(need)) >= 3), goal text, intervention text not null check (length(btrim(intervention)) >= 3), provided_by text not null default 'Caregiver',
  shifts text[] not null default '{}' check (shifts <@ '{day,evening,night}'::text[]), weekdays int[] not null default '{}' check (weekdays <@ '{0,1,2,3,4,5,6}'::int[]));
call app.protect('care_plan_items','resident','resident.read','care.plan','plan_id, resident_id, section, strengths, need, goal, intervention, provided_by, shifts, weekdays','section, strengths, need, goal, intervention, provided_by, shifts, weekdays');
grant delete on public.care_plan_items to authenticated;
create policy remove on public.care_plan_items for delete to authenticated using (app.can_for_resident(organisation_id,'care.plan',resident_id) and app.org_writable(organisation_id));
create function app.draft_items_only() returns trigger language plpgsql security definer set search_path = '' as $$
declare v public.care_plan_items := case when tg_op = 'DELETE' then old else new end;
begin
  perform app.need(exists (select 1 from public.care_plans p where p.id = v.plan_id and p.resident_id = v.resident_id and p.status = 'draft'), 'Only a draft can be changed. Start a new version');
  if tg_op = 'UPDATE' then perform app.need(new.plan_id = old.plan_id, 'Only a draft can be changed. Start a new version'); end if;
  return v;
end $$;
create trigger draft_only before insert or update or delete on public.care_plan_items for each row execute function app.draft_items_only();

create table public.signatures (like app.base including all, resident_id uuid not null,
  subject text not null check (subject in ('care_plan','document')), subject_id uuid not null, signer_name text not null check (length(btrim(signer_name)) >= 2),
  signer_role text not null check (signer_role in ('resident','representative','provider','case_manager','family','staff')), method text not null check (method in ('in_person','portal')),
  statement text not null, content_hash text not null, ip text, user_agent text);
call app.protect('signatures','resident','resident.read',null);
create trigger signed before update or delete on public.signatures for each row execute function app.refuse_signed_change();

-- ------------------------------------------------------------------------------------------ tasks
create table public.tasks (like app.base including all, facility_id uuid not null, resident_id uuid,
  title text not null check (length(btrim(title)) between 2 and 300), details text, kind text not null default 'task' check (kind in ('care','task','reminder','appointment','meeting')),
  shifts text[] not null default '{}' check (shifts <@ '{day,evening,night}'::text[]), weekdays int[] not null default '{}' check (weekdays <@ '{0,1,2,3,4,5,6}'::int[]),
  due_on date, due_time time, membership_id uuid, role_key text, needs_vitals boolean not null default false,
  care_plan_item_id uuid references public.care_plan_items on delete restrict, start_on date not null default current_date, ended_at timestamptz,
  check ((due_on is null) <> (shifts = '{}'))); -- either once, on a date, or repeating by shift
call app.protect('tasks','facility','(case when resident_id is null then app.can(organisation_id,''facility.read'',facility_id) else app.can_for_resident(organisation_id,''resident.read'',resident_id) end)','task.manage',
  'facility_id, resident_id, title, details, kind, shifts, weekdays, due_on, due_time, membership_id, role_key, needs_vitals, start_on','ended_at');
create table public.task_completions (like app.base including all, facility_id uuid not null, resident_id uuid, task_id uuid not null references public.tasks on delete restrict,
  on_date date not null, shift text check (shift in ('day','evening','night')), outcome text not null check (outcome in ('done','not_done')), reason text,
  check (outcome = 'done' or length(btrim(coalesce(reason,''))) >= 3), unique nulls not distinct (task_id, on_date, shift));
call app.protect('task_completions','facility','(case when resident_id is null then app.can(organisation_id,''facility.read'',facility_id) else app.can_for_resident(organisation_id,''resident.read'',resident_id) end)','(false)');

create function public.shift_tasks(p_org uuid, p_date date default null, p_shift text default null, p_facility uuid default null)
returns table (task_id uuid, facility_id uuid, facility_name text, resident_id uuid, resident_name text, title text, details text, kind text, needs_vitals boolean, due_time time,
  on_date date, shift text, assigned_to uuid, role_key text, outcome text, reason text, done_by text)
language sql stable security invoker set search_path = '' as $$
  select t.id, f.id, f.name, r.id, coalesce(r.preferred_name, r.first_name) || ' ' || r.last_name, t.title, t.details, t.kind, t.needs_vitals, t.due_time,
    w.on_date, w.shift, t.membership_id, t.role_key, c.outcome, c.reason, c.author_name
  from public.facilities f cross join lateral app.shift_at(f.id, now()) n
    join public.tasks t on t.facility_id = f.id and t.ended_at is null left join public.residents r on r.id = t.resident_id
    cross join lateral (select case when t.due_on is not null then t.due_on else coalesce(p_date, n.shift_date) end as on_date, case when t.due_on is null then coalesce(p_shift, n.shift) end as shift) w
    left join public.task_completions c on c.task_id = t.id and c.on_date = w.on_date and c.shift is not distinct from w.shift
  where f.organisation_id = p_org and t.organisation_id = p_org and (p_facility is null or f.id = p_facility) and (r.id is null or r.status = 'active')
    and case when t.due_on is not null then t.due_on = coalesce(p_date, n.shift_date) or (p_date is null and t.due_on < n.shift_date and c.id is null)
      else w.shift = any (t.shifts) and (t.weekdays = '{}' or extract(dow from w.on_date)::int = any (t.weekdays)) and t.start_on <= w.on_date end
  order by f.name, 5 nulls first, t.due_time nulls last, t.title;
$$;
create function public.complete_task(p_task uuid, p_date date, p_shift text, p_outcome text, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.tasks; v_today date;
begin
  select * into t from public.tasks where id = p_task;
  perform app.need(t.id is not null and app.org_writable(t.organisation_id) and case when t.resident_id is null
    then app.holds(t.organisation_id,'task.complete') and app.can(t.organisation_id,'facility.read',t.facility_id) else app.can_for_resident(t.organisation_id,'task.complete',t.resident_id) end);
  select shift_date into v_today from app.shift_at(t.facility_id, now());
  perform app.need(p_date between v_today - 1 and v_today or t.due_on is not null and p_date = t.due_on, 'Tasks can be charted for today and yesterday only');
  perform app.need(t.due_on is not null and p_shift is null or p_shift = any (t.shifts), 'This task is not due on that shift');
  perform app.need(p_outcome = 'done' or length(btrim(coalesce(p_reason,''))) >= 3, 'Say why it was not done');
  if t.needs_vitals and p_outcome = 'done' then
    perform app.need(exists (select 1 from public.vital_sets s where s.resident_id = t.resident_id and s.voided_at is null and s.taken_at > now() - interval '4 hours'), 'Record the vitals first');
  end if;
  insert into public.task_completions (organisation_id, facility_id, resident_id, task_id, on_date, shift, outcome, reason)
    values (t.organisation_id, t.facility_id, t.resident_id, t.id, p_date, p_shift, p_outcome, nullif(btrim(p_reason),''));
exception when unique_violation then raise exception 'Someone has already charted this' using errcode = '23514';
end $$;

create function public.revise_care_plan(p_resident uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.residents; v_new uuid; v_old uuid;
begin
  select * into r from public.residents where id = p_resident;
  perform app.need(app.can_for_resident(r.organisation_id,'care.plan',r.id) and app.org_writable(r.organisation_id));
  select id into v_new from public.care_plans where resident_id = r.id and status = 'draft';
  if found then return v_new; end if;
  select id into v_old from public.care_plans where resident_id = r.id and status = 'active';
  insert into public.care_plans (organisation_id, resident_id, facility_id, version) values (r.organisation_id, r.id, r.facility_id, (select coalesce(max(version),0)+1 from public.care_plans where resident_id = r.id)) returning id into v_new;
  insert into public.care_plan_items (organisation_id, plan_id, resident_id, section, strengths, need, goal, intervention, provided_by, shifts, weekdays)
    select organisation_id, v_new, resident_id, section, strengths, need, goal, intervention, provided_by, shifts, weekdays from public.care_plan_items where plan_id = v_old order by created_at;
  return v_new;
end $$;
create function app.plan_hash(p_plan uuid) returns text language sql stable security definer set search_path = '' as $$
  select encode(sha256(convert_to(coalesce(string_agg(concat_ws(E'\x1f', section, strengths, need, goal, intervention, provided_by, shifts::text, weekdays::text), E'\x1e' order by id),''),'UTF8')),'hex') from public.care_plan_items where plan_id = p_plan;
$$;
create function public.activate_care_plan(p_plan uuid, p_review date) returns void language plpgsql security definer set search_path = '' as $$
declare p public.care_plans; v_today date;
begin
  select * into p from public.care_plans where id = p_plan for update;
  perform app.need(p.id is not null and app.can_for_resident(p.organisation_id,'care.plan',p.resident_id) and app.org_writable(p.organisation_id));
  perform app.need(p.status = 'draft', 'This version is already in use');
  perform app.need(exists (select 1 from public.care_plan_items where plan_id = p.id), 'Add at least one need first');
  perform app.need(p_review > current_date and p_review <= current_date + 366, 'The next review must be within 12 months');
  select shift_date into v_today from app.shift_at(p.facility_id, now());
  update public.tasks set ended_at = now() where ended_at is null and care_plan_item_id in (select i.id from public.care_plan_items i join public.care_plans c on c.id = i.plan_id where c.resident_id = p.resident_id);
  update public.care_plans set status = 'superseded', superseded_at = now() where resident_id = p.resident_id and status = 'active';
  update public.care_plans set status = 'active', activated_at = now(), activated_by_name = app.author_name(p.organisation_id), review_due = p_review, content_hash = app.plan_hash(p.id) where id = p.id;
  insert into public.tasks (organisation_id, facility_id, resident_id, title, details, kind, shifts, weekdays, care_plan_item_id, start_on)
    select organisation_id, p.facility_id, resident_id, left(intervention, 300), need, 'care', shifts, weekdays, id, v_today from public.care_plan_items where plan_id = p.id and shifts <> '{}';
end $$;

-- -------------------------------------------------------------------------------------- documents
create table public.documents (like app.base including all, resident_id uuid, membership_id uuid, facility_id uuid,
  category text not null, title text not null check (length(btrim(title)) between 2 and 200), file_name text not null, mime text not null check (mime in ('application/pdf','image/png','image/jpeg','image/webp','text/plain')),
  size int not null check (size between 1 and 3200000), sha256 text not null, expires_on date, version int not null default 1, replaces_id uuid references public.documents on delete restrict,
  shared_family boolean not null default false, family_must_sign boolean not null default false, removed_at timestamptz, check (num_nonnulls(resident_id, membership_id) <= 1));
call app.protect('documents','org','(case when resident_id is not null then app.can_for_resident(organisation_id,''resident.read'',resident_id) when membership_id is not null then app.can_for_member(organisation_id,''member.read'',membership_id) or membership_id = app.member_id(organisation_id) else app.can(organisation_id,''document.manage'',facility_id) end)',
  '(case when resident_id is not null then app.can_for_resident(organisation_id,''document.manage'',resident_id) when membership_id is not null then app.can_for_member(organisation_id,''document.manage'',membership_id) else app.can(organisation_id,''document.manage'',facility_id) end)', null, 'removed_at, shared_family, family_must_sign');
create table app.document_files (document_id uuid primary key references public.documents on delete restrict, data bytea not null);
alter table app.document_files enable row level security;
create function public.add_document(p_org uuid, p_resident uuid, p_member uuid, p_facility uuid, p_category text, p_title text, p_file_name text, p_mime text, p_base64 text, p_expires date default null, p_replaces uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v bytea := decode(p_base64, 'base64'); v_id uuid; o public.documents;
begin
  perform app.need(app.org_writable(p_org) and case when p_resident is not null then app.can_for_resident(p_org,'document.manage',p_resident)
    when p_member is not null then app.can_for_member(p_org,'document.manage',p_member) else app.can(p_org,'document.manage',p_facility) end);
  -- Trust the first bytes, not the name.
  perform app.need(case p_mime when 'application/pdf' then substr(v,1,4) = '\x25504446' when 'image/png' then substr(v,1,4) = '\x89504e47' when 'image/jpeg' then substr(v,1,3) = '\xffd8ff'
    when 'image/webp' then substr(v,1,4) = '\x52494646' else position('\x00'::bytea in v) = 0 end, 'That file is not the type it says it is');
  if p_replaces is not null then
    select * into o from public.documents where id = p_replaces and organisation_id = p_org for update;
    perform app.need(o.resident_id is not distinct from p_resident and o.membership_id is not distinct from p_member and o.removed_at is null, 'That document has already been replaced');
    update public.documents set removed_at = now() where id = p_replaces;
  end if;
  insert into public.documents (organisation_id, resident_id, membership_id, facility_id, category, title, file_name, mime, size, sha256, expires_on, replaces_id, version)
    values (p_org, p_resident, p_member, p_facility, p_category, p_title, p_file_name, p_mime, length(v), encode(sha256(v),'hex'), p_expires, p_replaces, coalesce(o.version, 0) + 1) returning id into v_id;
  insert into app.document_files values (v_id, v);
  return v_id;
end $$;

-- ------------------------------------------------------------------------------ wounds and behavior
create table public.wounds (like app.base including all, resident_id uuid not null, site text not null check (length(btrim(site)) > 1), kind text not null check (kind in ('pressure','skin_tear','surgical','diabetic','venous','burn','other')), found_on date not null, healed_on date);
call app.protect('wounds','resident','resident.read','note.create','resident_id, site, kind, found_on','healed_on');
create table public.wound_checks (like app.base including all, resident_id uuid not null, wound_id uuid not null references public.wounds on delete restrict, length_mm int check (length_mm between 0 and 500), width_mm int check (width_mm between 0 and 500), depth_mm int check (depth_mm between 0 and 200),
  drainage text, notes text not null check (length(btrim(notes)) >= 3), worse boolean not null default false);
call app.protect('wound_checks','resident','resident.read','note.create','resident_id, wound_id, length_mm, width_mm, depth_mm, drainage, notes, worse');
create table public.behavior_logs (like app.base including all, resident_id uuid not null, occurred_at timestamptz not null, before_it text not null, behavior text not null, response text not null, result text not null);
call app.protect('behavior_logs','resident','resident.read','note.create','resident_id, occurred_at, before_it, behavior, response, result');

-- ---------------------------------------------------------------------------- alerts from anywhere
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.clinical_alerts'::regclass and pg_get_constraintdef(oid) like '%num_nonnulls%';
  execute format('alter table public.clinical_alerts drop constraint %I', c);
end $$;
alter table public.clinical_alerts add column source text, add column source_id uuid, add check (num_nonnulls(note_id, vital_set_id, incident_id, source_id) = 1 and (source is null) = (source_id is null));
create function app.raise_alert(p_org uuid, p_facility uuid, p_resident uuid, p_severity text, p_summary text, p_source text, p_id uuid) returns void language sql security definer set search_path = '' as $$
  insert into public.clinical_alerts (organisation_id, facility_id, resident_id, severity, summary, source, source_id) values (p_org, p_facility, p_resident, p_severity, p_summary, p_source, p_id);
$$;
create function app.alert_for_wound() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.worse then perform app.raise_alert(new.organisation_id, r.facility_id, r.id, 'critical', 'Wound looks worse: ' || w.site, 'wound', new.id) from public.residents r join public.wounds w on w.id = new.wound_id where r.id = new.resident_id; end if;
  return null;
end $$;
create trigger alert after insert on public.wound_checks for each row execute function app.alert_for_wound();

-- ------------------------------------------------------------------------------- nurse delegation
create table public.delegations (like app.base including all, resident_id uuid not null, facility_id uuid not null, membership_id uuid not null,
  task text not null check (task in ('oral','topical','eye_ear_nose','inhaled','insulin','other_injection','rectal','glucose_check','other')),
  instructions text not null check (length(btrim(instructions)) >= 10), nurse_assessment text not null check (length(btrim(nurse_assessment)) >= 10),
  consent_by text not null check (length(btrim(consent_by)) >= 2), consent_on date not null, core_training_on date not null, diabetes_training_on date, competency_on date not null,
  started_on date not null default current_date, next_visit_due date not null, rescinded_at timestamptz, rescinded_by_name text, rescind_reason text,
  check (task <> 'insulin' or diabetes_training_on is not null), check (greatest(consent_on, core_training_on, diabetes_training_on, competency_on) <= current_date + 1));
create unique index delegations_current on public.delegations (resident_id, membership_id, task) where rescinded_at is null;
call app.protect('delegations','resident','(app.can(organisation_id,''delegation.read'',facility_id) or membership_id = app.member_id(organisation_id))',null);
create table public.delegation_visits (like app.base including all, resident_id uuid not null, facility_id uuid not null, delegation_id uuid not null references public.delegations on delete restrict, visited_on date not null, findings text not null check (length(btrim(findings)) >= 3), next_visit_due date not null);
call app.protect('delegation_visits','facility','delegation.read',null);
-- WAC 246-840-930: at least every 90 days, and for insulin at least every two weeks during the first four weeks.
create function app.visit_limit(p_task text, p_started date, p_from date) returns date language sql immutable set search_path = '' as $$
  select case when p_task = 'insulin' and p_from < p_started + 28 then p_from + 14 else p_from + 90 end;
$$;
create function public.create_delegation(p_resident uuid, p_member uuid, p_task text, p_instructions text, p_assessment text, p_consent_by text, p_consent_on date, p_core date, p_diabetes date, p_competency date, p_next date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.residents; m public.memberships; v uuid;
begin
  select * into r from public.residents where id = p_resident;
  perform app.need(app.can_for_resident(r.organisation_id,'delegation.manage',r.id) and app.org_writable(r.organisation_id));
  select * into m from public.memberships where id = p_member and organisation_id = r.organisation_id and status = 'active';
  perform app.need(m.id is not null and m.user_id <> (select auth.uid()) and (m.all_facilities or r.facility_id = any (m.facility_ids)), 'Choose a caregiver who works in this home');
  perform app.need(p_core is not null, 'Core delegation training is needed first');
  perform app.need(p_task <> 'insulin' or p_diabetes is not null, 'Insulin needs the diabetes training first');
  perform app.need(p_next > current_date and p_next <= app.visit_limit(p_task, current_date, current_date), case when p_task = 'insulin' then 'Insulin needs a visit within two weeks' else 'The next visit must be within 90 days' end);
  insert into public.delegations (organisation_id, resident_id, facility_id, membership_id, task, instructions, nurse_assessment, consent_by, consent_on, core_training_on, diabetes_training_on, competency_on, next_visit_due)
    values (r.organisation_id, r.id, r.facility_id, m.id, p_task, p_instructions, p_assessment, p_consent_by, p_consent_on, p_core, p_diabetes, p_competency, p_next) returning id into v;
  return v;
exception when unique_violation then raise exception 'This task is already delegated to this caregiver' using errcode = '23514';
end $$;
create function public.record_delegation_visit(p_delegation uuid, p_on date, p_findings text, p_next date) returns void language plpgsql security definer set search_path = '' as $$
declare d public.delegations;
begin
  select * into d from public.delegations where id = p_delegation for update;
  perform app.need(d.id is not null and app.can(d.organisation_id,'delegation.manage',d.facility_id) and app.org_writable(d.organisation_id));
  perform app.need(d.rescinded_at is null, 'This delegation has ended');
  perform app.need(p_on between d.started_on and current_date + 1, 'Check the visit date');
  perform app.need(p_next > p_on and p_next <= app.visit_limit(d.task, d.started_on, p_on), 'The next visit is too far away for this task');
  insert into public.delegation_visits (organisation_id, resident_id, facility_id, delegation_id, visited_on, findings, next_visit_due) values (d.organisation_id, d.resident_id, d.facility_id, d.id, p_on, p_findings, p_next);
  update public.delegations set next_visit_due = p_next where id = d.id;
end $$;
create function public.rescind_delegation(p_delegation uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare d public.delegations;
begin
  select * into d from public.delegations where id = p_delegation for update;
  perform app.need(d.id is not null and app.can(d.organisation_id,'delegation.manage',d.facility_id)); -- allowed even when the plan has lapsed
  perform app.need(length(btrim(coalesce(p_reason,''))) >= 3, 'Give a reason');
  update public.delegations set rescinded_at = now(), rescind_reason = btrim(p_reason), rescinded_by_name = app.author_name(d.organisation_id) where id = d.id and rescinded_at is null;
end $$;

-- ------------------------------------------------------------------------------------ medications
alter table public.organisations add column med_window_minutes int not null default 60 check (med_window_minutes between 15 and 240);
grant update (med_window_minutes) on public.organisations to authenticated;
create table public.medication_orders (like app.base including all, resident_id uuid not null, facility_id uuid not null,
  drug text not null check (length(btrim(drug)) >= 2), strength text not null, form text not null, route text not null, dose text not null, dose_quantity numeric not null check (dose_quantity > 0),
  prn boolean not null default false, times time[] not null default '{}', weekdays int[] not null default '{}' check (weekdays <@ '{0,1,2,3,4,5,6}'::int[]),
  prn_reason text, prn_max_24h int check (prn_max_24h between 1 and 24), prn_min_hours numeric check (prn_min_hours between 0 and 72), prn_followup_minutes int not null default 60 check (prn_followup_minutes between 10 and 480),
  indication text not null, instructions text, prescriber text not null, controlled boolean not null default false,
  help_level text not null check (help_level in ('self','assist','administer')), delegation_task text check (delegation_task in ('oral','topical','eye_ear_nose','inhaled','insulin','other_injection','rectal','other')),
  vital_key text references public.vital_types, start_on date not null, stop_on date check (stop_on >= start_on),
  allergy_override text, duplicate_override text, on_hand numeric check (on_hand >= 0), refill_at numeric,
  status text not null default 'entered' check (status in ('entered','active','stopped')), replaces_id uuid references public.medication_orders on delete restrict,
  verified_at timestamptz, verified_by uuid, verified_by_name text, stopped_at timestamptz, stopped_by_name text, stop_reason text,
  check (case when prn then times = '{}' and prn_max_24h is not null and prn_min_hours is not null and length(btrim(coalesce(prn_reason,''))) > 1 else cardinality(times) between 1 and 12 end),
  check (help_level <> 'administer' or delegation_task is not null), check (not controlled or on_hand is not null));
call app.protect('medication_orders','resident','resident.read','med.order',
  'resident_id, drug, strength, form, route, dose, dose_quantity, prn, times, weekdays, prn_reason, prn_max_24h, prn_min_hours, prn_followup_minutes, indication, instructions, prescriber, controlled, help_level, delegation_task, vital_key, start_on, stop_on, allergy_override, duplicate_override, on_hand, refill_at, replaces_id','refill_at');
create function app.check_order() returns trigger language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select string_agg(a.substance, ', ') into v from public.allergies a where a.resident_id = new.resident_id and a.removed_at is null and a.kind in ('drug','other')
    and (lower(new.drug) like '%' || lower(btrim(a.substance)) || '%' or lower(btrim(a.substance)) like '%' || lower(btrim(new.drug)) || '%');
  perform app.need(v is null or length(btrim(coalesce(new.allergy_override,''))) >= 5, 'Allergy on record: ' || coalesce(v,'') || '. Call the prescriber, then write what they said');
  perform app.need(length(btrim(coalesce(new.duplicate_override,''))) >= 5 or not exists (select 1 from public.medication_orders o where o.resident_id = new.resident_id and o.status <> 'stopped' and lower(btrim(o.drug)) = lower(btrim(new.drug)) and o.id is distinct from new.replaces_id),
    'This resident already has an order for this drug. Say why both are needed');
  perform app.need(new.replaces_id is null or exists (select 1 from public.medication_orders o where o.id = new.replaces_id and o.resident_id = new.resident_id and o.status = 'active'), 'The order being changed is no longer active');
  return new;
end $$;
create trigger check_order before insert on public.medication_orders for each row execute function app.check_order();

create table public.dose_records (like app.base including all, resident_id uuid not null, facility_id uuid not null, order_id uuid not null references public.medication_orders on delete restrict,
  scheduled_at timestamptz, outcome text not null check (outcome in ('given','refused','held','not_available','away','self_given')), reason text, charted_at timestamptz not null default now(), quantity numeric not null default 0,
  delegation_id uuid references public.delegations on delete restrict, followup_due timestamptz, followup text, followup_helped boolean, followup_by_name text, followup_at timestamptz,
  voided_at timestamptz, voided_by_name text, void_reason text);
create unique index dose_records_once on public.dose_records (order_id, scheduled_at) where voided_at is null and scheduled_at is not null;
create index dose_records_order_idx on public.dose_records (order_id, charted_at desc);
call app.protect('dose_records','resident','resident.read',null);
create table public.stock_moves (like app.base including all, resident_id uuid not null, facility_id uuid not null, order_id uuid not null references public.medication_orders on delete restrict,
  kind text not null check (kind in ('count','received','destroyed','returned','correction')), quantity numeric not null check (quantity >= 0), expected numeric, reason text,
  status text not null default 'done' check (status in ('waiting','done')), witness_id uuid, witness_name text, witnessed_at timestamptz, check (witness_id is null or witness_id <> author_id));
call app.protect('stock_moves','resident','resident.read',null);
create table public.refill_requests (like app.base including all, resident_id uuid not null, order_id uuid not null references public.medication_orders on delete restrict, note text, status text not null default 'requested' check (status in ('requested','received','canceled')), closed_at timestamptz);
call app.protect('refill_requests','resident','resident.read','med.administer','resident_id, order_id, note','status, closed_at');
create table public.med_reconciliations (like app.base including all, resident_id uuid not null, trigger text not null check (trigger in ('admission','hospital_return','order_change','monthly')), compared_with text not null, findings text not null check (length(btrim(findings)) >= 3));
call app.protect('med_reconciliations','resident','resident.read','med.verify','resident_id, trigger, compared_with, findings');

create function public.verify_order(p_order uuid) returns void language plpgsql security definer set search_path = '' as $$
declare o public.medication_orders;
begin
  select * into o from public.medication_orders where id = p_order for update;
  perform app.need(o.id is not null and app.can_for_resident(o.organisation_id,'med.verify',o.resident_id) and app.org_writable(o.organisation_id));
  perform app.need(o.status = 'entered', 'This order is not waiting for verification');
  perform app.need(o.author_id is distinct from (select auth.uid()), 'A second person must verify the order');
  if o.replaces_id is not null then
    update public.medication_orders set status = 'stopped', stopped_at = now(), stopped_by_name = app.author_name(o.organisation_id), stop_reason = 'Changed by a new order' where id = o.replaces_id and status = 'active';
    if o.on_hand is null then update public.medication_orders set on_hand = (select x.on_hand from public.medication_orders x where x.id = o.replaces_id) where id = o.id and exists (select 1 from public.medication_orders x where x.id = o.replaces_id and x.strength = o.strength and x.form = o.form); end if;
  end if;
  update public.medication_orders set status = 'active', verified_at = now(), verified_by = (select auth.uid()), verified_by_name = app.author_name(o.organisation_id) where id = o.id;
end $$;
create function public.stop_order(p_order uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare o public.medication_orders;
begin
  select * into o from public.medication_orders where id = p_order for update;
  perform app.need(o.id is not null and app.can_for_resident(o.organisation_id,'med.order',o.resident_id) and app.org_writable(o.organisation_id));
  perform app.need(length(btrim(coalesce(p_reason,''))) >= 3, 'Give a reason');
  update public.medication_orders set status = 'stopped', stopped_at = now(), stopped_by_name = app.author_name(o.organisation_id), stop_reason = btrim(p_reason) where id = o.id and status <> 'stopped';
end $$;

-- The delegation this person would rely on. Raises when they need one and don't have it.
create function app.dose_authority(o public.medication_orders) returns uuid language plpgsql stable security definer set search_path = '' as $$
declare v_role text; v uuid;
begin
  select r.key into v_role from public.memberships m join public.roles r on r.id = m.role_id where m.id = app.member_id(o.organisation_id);
  if o.help_level <> 'administer' or v_role = 'registered_nurse' then return null; end if;
  select id into v from public.delegations d where d.resident_id = o.resident_id and d.membership_id = app.member_id(o.organisation_id) and d.task = o.delegation_task and d.rescinded_at is null;
  perform app.need(v is not null, 'A nurse must delegate this task to you before you can chart it');
  return v;
end $$;
create function public.chart_dose(p_order uuid, p_scheduled timestamptz, p_outcome text, p_reason text default null, p_checked boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.medication_orders; r public.residents; v_tz text; v_window interval; v_local timestamp; v_id uuid; v_deleg uuid; v_last timestamptz; v_reason text := nullif(btrim(p_reason),'');
begin
  select * into o from public.medication_orders where id = p_order for update; -- one person at a time per order
  perform app.need(o.id is not null and app.can_for_resident(o.organisation_id,'med.administer',o.resident_id) and app.org_writable(o.organisation_id));
  perform app.need(o.status = 'active', 'This order is not active');
  select * into r from public.residents where id = o.resident_id;
  select f.timezone, make_interval(mins => g.med_window_minutes) into v_tz, v_window from public.facilities f join public.organisations g on g.id = f.organisation_id where f.id = o.facility_id;
  v_deleg := app.dose_authority(o);
  if o.prn then
    perform app.need(p_scheduled is null and p_outcome in ('given','self_given'), 'As-needed medication is charted when it is given');
    perform app.need((now() at time zone v_tz)::date between o.start_on and coalesce(o.stop_on, 'infinity'), 'This order is not in use today');
    perform app.need(v_reason is not null, 'Say why it is needed');
    select max(charted_at) into v_last from public.dose_records where order_id = o.id and voided_at is null;
    perform app.need(v_last is null or now() >= v_last + make_interval(secs => o.prn_min_hours * 3600), 'Too soon. The next dose can be given at ' || to_char((v_last + make_interval(secs => o.prn_min_hours * 3600)) at time zone v_tz, 'HH12:MI AM'));
    perform app.need((select count(*) from public.dose_records where order_id = o.id and voided_at is null and charted_at > now() - interval '24 hours') < o.prn_max_24h, 'The limit for 24 hours has been reached. Call the nurse');
  else
    perform app.need(p_scheduled is not null, 'Choose a scheduled time');
    v_local := p_scheduled at time zone v_tz;
    perform app.need(v_local::time = any (o.times) and v_local::date between o.start_on and coalesce(o.stop_on,'infinity') and (o.weekdays = '{}' or extract(dow from v_local)::int = any (o.weekdays)) and p_scheduled >= o.verified_at - v_window, 'There is no dose at that time');
    perform app.need(p_scheduled <= now() + interval '12 hours' and p_scheduled > now() - interval '48 hours', 'That dose is too far from now to chart');
    if p_outcome in ('given','self_given') and p_scheduled not between now() - v_window and now() + v_window then perform app.need(v_reason is not null, 'This is outside the time window. Say why'); end if;
    if p_outcome in ('refused','held','not_available') then perform app.need(v_reason is not null, 'Give a reason'); end if;
  end if;
  perform app.need(r.status not in ('discharged','deceased'), 'This record is closed');
  perform app.need(p_outcome = 'away' or r.status not in ('hospital','leave_of_absence'), 'The resident is away');
  if p_outcome = 'given' then
    perform app.need(p_checked, 'Confirm the right resident, drug, dose, route and time');
    if o.vital_key is not null then perform app.need(exists (select 1 from public.vital_readings v join public.vital_sets s on s.id = v.set_id where s.resident_id = r.id and v.vital_key = o.vital_key and s.voided_at is null and s.taken_at > now() - interval '1 hour'),
      'Take this first: ' || (select lower(name) from public.vital_types where key = o.vital_key)); end if;
    perform app.need(o.on_hand is null or o.on_hand >= o.dose_quantity, 'The count shows none left. Correct the count first');
    update public.medication_orders set on_hand = on_hand - dose_quantity where id = o.id and on_hand is not null;
  end if;
  insert into public.dose_records (organisation_id, resident_id, facility_id, order_id, scheduled_at, outcome, reason, quantity, delegation_id, followup_due)
    values (o.organisation_id, o.resident_id, o.facility_id, o.id, p_scheduled, p_outcome, v_reason, case p_outcome when 'given' then o.dose_quantity else 0 end, v_deleg, case when o.prn then now() + make_interval(mins => o.prn_followup_minutes) end) returning id into v_id;
  if p_outcome in ('refused','held','not_available') then
    perform app.raise_alert(o.organisation_id, o.facility_id, o.resident_id, 'warning', o.drug || ' ' || replace(p_outcome,'_',' ') || ': ' || v_reason, 'dose', v_id); end if;
  return v_id;
exception when unique_violation then raise exception 'Someone has already charted this dose' using errcode = '23514';
end $$;
create function public.follow_up_dose(p_record uuid, p_helped boolean, p_text text) returns void language plpgsql security definer set search_path = '' as $$
declare d public.dose_records;
begin
  select * into d from public.dose_records where id = p_record for update;
  perform app.need(d.id is not null and app.can_for_resident(d.organisation_id,'med.administer',d.resident_id) and app.org_writable(d.organisation_id));
  perform app.need(d.followup_due is not null and d.followup_at is null and d.voided_at is null, 'No follow-up is waiting');
  perform app.need(length(btrim(coalesce(p_text,''))) >= 3, 'Write how it worked');
  update public.dose_records set followup = btrim(p_text), followup_helped = p_helped, followup_at = now(), followup_by_name = app.author_name(d.organisation_id) where id = d.id;
  if not p_helped then perform app.raise_alert(d.organisation_id, d.facility_id, d.resident_id, 'warning', 'As-needed medication did not help: ' || btrim(p_text), 'dose', d.id); end if;
end $$;
create function public.void_dose(p_record uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare d public.dose_records;
begin
  select * into d from public.dose_records where id = p_record for update;
  perform app.need(d.id is not null and app.org_writable(d.organisation_id) and (app.can_for_resident(d.organisation_id,'med.order',d.resident_id) or d.author_id = (select auth.uid()) and app.can_for_resident(d.organisation_id,'med.administer',d.resident_id)));
  perform app.need(d.voided_at is null, 'Already marked as a mistake');
  perform app.need(length(btrim(coalesce(p_reason,''))) >= 3, 'Give a reason');
  update public.dose_records set voided_at = now(), void_reason = btrim(p_reason), voided_by_name = app.author_name(d.organisation_id) where id = d.id;
  update public.medication_orders set on_hand = on_hand + d.quantity where id = d.order_id and on_hand is not null and d.quantity > 0;
  perform app.raise_alert(d.organisation_id, d.facility_id, d.resident_id, 'warning', 'A dose was charted by mistake: ' || btrim(p_reason), 'dose_void', d.id);
end $$;

-- Scheduled doses for one day, with what happened to each.
-- The people a caller may see are worked out once, not once for every dose, so this stays quick for large organisations.
create function app.doses(p_org uuid, p_from date, p_to date, p_facility uuid, p_resident uuid)
returns table (order_id uuid, resident_id uuid, resident_name text, room text, resident_status text, facility_id uuid, facility_name text, timezone text, drug text, strength text, dose text, route text, instructions text, help_level text, controlled boolean, vital_key text,
  scheduled_at timestamptz, state text, record_id uuid, reason text, charted_at timestamptz, charted_by text)
language sql stable security definer set search_path = '' as $$
  with seen as materialized (select r.* from public.residents r where r.organisation_id = p_org and (p_resident is null or r.id = p_resident) and (p_facility is null or r.facility_id = p_facility) and app.can(p_org,'resident.read',r.facility_id,r.id))
  select o.id, r.id, coalesce(r.preferred_name, r.first_name) || ' ' || r.last_name, r.room, r.status, f.id, f.name, f.timezone, o.drug, o.strength, o.dose, o.route, o.instructions, o.help_level, o.controlled, o.vital_key, s.at,
    coalesce(d.outcome, case when now() > s.at + w.w then 'late' when now() >= s.at - w.w then 'due' else 'upcoming' end), d.id, d.reason, d.charted_at, d.author_name
  from seen r join public.medication_orders o on o.resident_id = r.id and o.organisation_id = p_org join public.facilities f on f.id = o.facility_id join public.organisations g on g.id = o.organisation_id
    cross join lateral (select make_interval(mins => g.med_window_minutes) w) w
    cross join lateral (select x::date d from generate_series(coalesce(p_from, (now() at time zone f.timezone)::date), coalesce(p_to, (now() at time zone f.timezone)::date), interval '1 day') x) day cross join lateral unnest(o.times) t(t)
    cross join lateral (select (day.d + t.t) at time zone f.timezone as at) s
    left join public.dose_records d on d.order_id = o.id and d.scheduled_at = s.at and d.voided_at is null
  where not o.prn and o.verified_at is not null
    and day.d between o.start_on and coalesce(o.stop_on,'infinity') and (o.weekdays = '{}' or extract(dow from day.d)::int = any (o.weekdays))
    and (d.id is not null or s.at >= o.verified_at - w.w and (o.stopped_at is null or s.at < o.stopped_at) and r.status not in ('discharged','deceased'));
$$;
create function public.doses_for_day(p_org uuid, p_date date default null, p_resident uuid default null, p_facility uuid default null)
returns table (order_id uuid, resident_id uuid, resident_name text, room text, resident_status text, facility_id uuid, facility_name text, timezone text, drug text, strength text, dose text, route text, instructions text, help_level text, controlled boolean, vital_key text,
  scheduled_at timestamptz, state text, record_id uuid, reason text, charted_at timestamptz, charted_by text)
language sql stable security definer set search_path = '' as $$ select * from app.doses(p_org, p_date, p_date, p_facility, p_resident) d order by d.scheduled_at, d.resident_name, d.drug $$;
-- Counts for the first screen. A long list could be cut off on its way to the app. A count can't.
create function public.today_counts(p_org uuid) returns table (facility_id uuid, due int, late int, tasks_left int) language sql stable security invoker set search_path = '' as $$
  with d as (select x.facility_id f, count(*) filter (where x.state = 'due') due, count(*) filter (where x.state = 'late') late from public.doses_for_day(p_org) x group by 1),
  t as (select x.facility_id f, count(*) filter (where x.outcome is null) n from public.shift_tasks(p_org) x group by 1)
  select coalesce(d.f, t.f), coalesce(d.due,0)::int, coalesce(d.late,0)::int, coalesce(t.n,0)::int from d full join t on t.f = d.f;
$$;

create function public.record_stock(p_order uuid, p_kind text, p_quantity numeric, p_reason text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare o public.medication_orders; v uuid; v_wait boolean;
begin
  select * into o from public.medication_orders where id = p_order for update;
  perform app.need(o.id is not null and app.can_for_resident(o.organisation_id,'med.administer',o.resident_id) and app.org_writable(o.organisation_id));
  perform app.need(p_quantity >= 0 and p_kind in ('count','received','destroyed','returned','correction'), 'Enter a number');
  perform app.need(p_kind in ('count','received') or length(btrim(coalesce(p_reason,''))) >= 3, 'Give a reason');
  perform app.need(p_kind not in ('destroyed','returned') or coalesce(o.on_hand,0) >= p_quantity, 'That is more than the count shows');
  perform app.need(p_kind <> 'correction' or app.can_for_resident(o.organisation_id,'med.order',o.resident_id));
  v_wait := o.controlled; -- every change to a controlled drug needs a second person
  insert into public.stock_moves (organisation_id, resident_id, facility_id, order_id, kind, quantity, expected, reason, status) values (o.organisation_id, o.resident_id, o.facility_id, o.id, p_kind, p_quantity, o.on_hand, nullif(btrim(p_reason),''), case when v_wait then 'waiting' else 'done' end) returning id into v;
  if not v_wait then perform app.apply_stock(v); end if;
  return v;
end $$;
create function app.apply_stock(p_move uuid) returns void language plpgsql security definer set search_path = '' as $$
declare m public.stock_moves; o public.medication_orders;
begin
  select * into m from public.stock_moves where id = p_move; select * into o from public.medication_orders where id = m.order_id for update;
  if m.kind = 'count' then
    if o.controlled and m.quantity is distinct from m.expected then
      perform app.raise_alert(o.organisation_id, o.facility_id, o.resident_id, 'critical', format('Controlled drug count is wrong: %s, counted %s, expected %s', o.drug, trim_scale(m.quantity), trim_scale(m.expected)), 'count', m.id); -- the number stays until someone explains it with a correction
    elsif not o.controlled then update public.medication_orders set on_hand = m.quantity where id = o.id; end if;
  else
    update public.medication_orders set on_hand = case m.kind when 'received' then coalesce(on_hand,0) + m.quantity when 'correction' then m.quantity else on_hand - m.quantity end where id = o.id;
    if m.kind = 'received' then update public.refill_requests set status = 'received', closed_at = now() where order_id = o.id and status = 'requested'; end if;
  end if;
end $$;
create function public.witness_stock(p_move uuid) returns void language plpgsql security definer set search_path = '' as $$
declare m public.stock_moves;
begin
  select * into m from public.stock_moves where id = p_move for update;
  perform app.need(m.id is not null and app.can_for_resident(m.organisation_id,'med.administer',m.resident_id) and app.org_writable(m.organisation_id));
  perform app.need(m.status = 'waiting', 'This is already confirmed');
  perform app.need(m.author_id is distinct from (select auth.uid()), 'A second person must confirm this');
  update public.stock_moves set status = 'done', witness_id = (select auth.uid()), witness_name = app.author_name(m.organisation_id), witnessed_at = now() where id = m.id;
  perform app.apply_stock(m.id);
end $$;

call app.expose('shift_tasks','complete_task','revise_care_plan','activate_care_plan','add_document','create_delegation','record_delegation_visit','rescind_delegation',
  'verify_order','stop_order','chart_dose','follow_up_dose','void_dose','doses_for_day','today_counts','record_stock','witness_stock');

-- ===== 20261224000900_operations.sql =====
-- Staffing, billing, compliance, intake, family portal, messages, home visits and reports.
call app.allow('staff.manage','Manage credentials, schedules and timesheets','{"org_admin":"organisation","facility_manager":"facility"}');
call app.allow('schedule.read','View the schedule','{"org_admin":"organisation","facility_manager":"facility","registered_nurse":"facility","med_tech":"facility","caregiver":"facility"}');
call app.allow('billing.manage','Manage rates, invoices, payments and resident funds','{"org_admin":"organisation","billing_admin":"organisation"}');
call app.allow('compliance.read','View compliance gaps and drills','{"org_admin":"organisation","facility_manager":"facility","registered_nurse":"facility","licensor":"facility"}');
call app.allow('compliance.manage','Record drills and corrective plans','{"org_admin":"organisation","facility_manager":"facility"}');
call app.allow('inquiry.manage','Manage inquiries and tours','{"org_admin":"organisation","facility_manager":"facility"}');
call app.allow('message.use','Use team messages','{"org_admin":"organisation","facility_manager":"facility","registered_nurse":"facility","med_tech":"facility","caregiver":"facility"}');
call app.allow('family.share','Share updates with families','{"org_admin":"organisation","facility_manager":"facility","registered_nurse":"facility"}');
call app.allow('report.read','View reports','{"org_admin":"organisation","facility_manager":"facility","registered_nurse":"facility"}');
call app.allow('visit.manage','Schedule and approve home visits','{"org_admin":"organisation","facility_manager":"facility"}');

-- ---------------------------------------------------------------------------------------- family
-- A family member sees one resident, and only the categories the resident agreed to share.
create table public.family_access (like app.base including all, resident_id uuid not null, membership_id uuid not null, relationship text not null, categories text[] not null default '{updates}' check (categories <@ '{updates,documents,invoices,messages}'::text[]), consent_by text not null check (length(btrim(consent_by)) >= 2), ended_at timestamptz);
create unique index family_access_current on public.family_access (resident_id, membership_id) where ended_at is null;
create function app.family_can(p_org uuid, p_resident uuid, p_category text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.family_access a where a.resident_id = p_resident and a.organisation_id = p_org and a.membership_id = app.member_id(p_org) and a.ended_at is null and p_category = any (a.categories));
$$;
grant execute on function app.family_can(uuid,uuid,text) to authenticated;
call app.protect('family_access','resident','(app.can_for_resident(organisation_id,''family.share'',resident_id) or membership_id = app.member_id(organisation_id))','family.share',null,'categories, ended_at');

-- -------------------------------------------------------------------------------------- workforce
create table public.credentials (like app.base including all, membership_id uuid not null, kind text not null check (length(btrim(kind)) >= 2), number text, issued_on date, expires_on date, blocks_work boolean not null default false, removed_at timestamptz);
call app.protect('credentials','member','(app.can_for_member(organisation_id,''staff.manage'',membership_id) or membership_id = app.member_id(organisation_id))','staff.manage','membership_id, kind, number, issued_on, expires_on, blocks_work','removed_at');
create table public.policies (like app.base including all, title text not null check (length(btrim(title)) >= 3), body text not null check (length(btrim(body)) >= 10), retired_at timestamptz);
call app.protect('policies','org','(app.is_member(organisation_id))','(app.can(organisation_id,''organisation.update''))','title, body','retired_at');
create table public.policy_acks (like app.base including all, policy_id uuid not null references public.policies on delete restrict, membership_id uuid not null, unique (policy_id, membership_id));
call app.protect('policy_acks','member','(app.can_for_member(organisation_id,''staff.manage'',membership_id) or membership_id = app.member_id(organisation_id))','(membership_id = app.member_id(organisation_id))','policy_id, membership_id');

create table public.shifts (like app.base including all, facility_id uuid not null, membership_id uuid, starts_at timestamptz not null, ends_at timestamptz not null, note text, published_at timestamptz, canceled_at timestamptz, wanted_by uuid,
  check (ends_at > starts_at and ends_at <= starts_at + interval '24 hours'));
call app.protect('shifts','facility','(app.can(organisation_id,''staff.manage'',facility_id) or published_at is not null and app.can(organisation_id,''schedule.read'',facility_id))',null);
create index shifts_time_idx on public.shifts (organisation_id, facility_id, starts_at) where canceled_at is null;
create index shifts_member_idx on public.shifts (membership_id, starts_at) where canceled_at is null;
create table public.time_off (like app.base including all, membership_id uuid not null, from_on date not null, to_on date not null, reason text, status text not null default 'requested' check (status in ('requested','approved','declined')), check (to_on >= from_on));
call app.protect('time_off','member','(app.can_for_member(organisation_id,''staff.manage'',membership_id) or membership_id = app.member_id(organisation_id))','(membership_id = app.member_id(organisation_id))','membership_id, from_on, to_on, reason');
drop trigger signed on public.time_off;

-- Hard stops raise. Softer worries come back as a list for the manager to weigh.
create function app.shift_problems(p_org uuid, p_member uuid, p_facility uuid, p_from timestamptz, p_to timestamptz, p_ignore uuid) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare m public.memberships; v text[] := '{}'; v_tz text; v_hours numeric; x text;
begin
  select * into m from public.memberships where id = p_member and organisation_id = p_org and status = 'active';
  select timezone into v_tz from public.facilities where id = p_facility;
  perform app.need(m.id is not null and (m.all_facilities or p_facility = any (m.facility_ids)), 'This person does not work in this facility');
  perform app.need(not exists (select 1 from public.shifts s where s.membership_id = p_member and s.canceled_at is null and s.id is distinct from p_ignore and s.starts_at < p_to and s.ends_at > p_from), m.display_name || ' already has a shift at that time');
  select string_agg(kind, ', ') into x from public.credentials where membership_id = p_member and removed_at is null and blocks_work and expires_on < (p_to at time zone v_tz)::date;
  perform app.need(x is null, m.display_name || ' is not cleared to work. Expired: ' || coalesce(x,''));
  select string_agg(kind, ', ') into x from public.credentials where membership_id = p_member and removed_at is null and not blocks_work and expires_on < (p_to at time zone v_tz)::date;
  if x is not null then v := v || ('Expired: ' || x); end if;
  if exists (select 1 from public.time_off t where t.membership_id = p_member and t.status = 'approved' and (p_from at time zone v_tz)::date <= t.to_on and (p_to at time zone v_tz)::date >= t.from_on) then v := v || 'Has approved time off'::text; end if;
  select coalesce(sum(extract(epoch from s.ends_at - s.starts_at)),0)/3600 + extract(epoch from p_to - p_from)/3600 into v_hours from public.shifts s where s.membership_id = p_member and s.canceled_at is null and s.id is distinct from p_ignore
    and date_trunc('week', s.starts_at at time zone v_tz) = date_trunc('week', p_from at time zone v_tz);
  if v_hours > 40 then v := v || format('%s hours this week', round(v_hours,1)); end if;
  return v;
end $$;
create function public.save_shift(p_id uuid, p_facility uuid, p_member uuid, p_from timestamptz, p_to timestamptz, p_note text default null) returns text[]
language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v text[] := '{}'; s public.shifts;
begin
  select organisation_id into v_org from public.facilities where id = p_facility;
  perform app.need(app.can(v_org,'staff.manage',p_facility) and app.org_writable(v_org));
  if p_member is not null then perform 1 from public.memberships where id = p_member for update; v := app.shift_problems(v_org, p_member, p_facility, p_from, p_to, p_id); end if;
  if p_id is null then insert into public.shifts (organisation_id, facility_id, membership_id, starts_at, ends_at, note) values (v_org, p_facility, p_member, p_from, p_to, nullif(btrim(p_note),''));
  else
    select * into s from public.shifts where id = p_id for update;
    perform app.need(s.organisation_id = v_org and app.can(v_org,'staff.manage',s.facility_id) and s.canceled_at is null);
    update public.shifts set facility_id = p_facility, membership_id = p_member, starts_at = p_from, ends_at = p_to, note = nullif(btrim(p_note),''), wanted_by = null where id = p_id;
  end if;
  return v;
end $$;
create function public.shift_action(p_id uuid, p_action text) returns void language plpgsql security definer set search_path = '' as $$
declare s public.shifts; v_me uuid; v_manage boolean;
begin
  select * into s from public.shifts where id = p_id for update;
  v_me := app.member_id(s.organisation_id); v_manage := app.can(s.organisation_id,'staff.manage',s.facility_id);
  perform app.need(s.id is not null and s.canceled_at is null and app.org_writable(s.organisation_id));
  if p_action = 'publish' then perform app.need(v_manage); update public.shifts set published_at = coalesce(published_at, now()) where id = p_id;
  elsif p_action = 'cancel' then perform app.need(v_manage); update public.shifts set canceled_at = now() where id = p_id;
  elsif p_action = 'ask' then -- someone offers to take an open shift, or a colleague's
    perform app.need(app.can(s.organisation_id,'schedule.read',s.facility_id) and s.published_at is not null and s.starts_at > now() and s.membership_id is distinct from v_me);
    perform app.shift_problems(s.organisation_id, v_me, s.facility_id, s.starts_at, s.ends_at, s.id);
    update public.shifts set wanted_by = v_me where id = p_id;
  elsif p_action = 'approve' then
    perform app.need(v_manage and s.wanted_by is not null);
    perform app.shift_problems(s.organisation_id, s.wanted_by, s.facility_id, s.starts_at, s.ends_at, s.id);
    update public.shifts set membership_id = s.wanted_by, wanted_by = null where id = p_id;
  elsif p_action = 'decline' then perform app.need(v_manage or s.wanted_by = v_me); update public.shifts set wanted_by = null where id = p_id;
  else raise exception 'Not allowed' using errcode = '42501'; end if;
end $$;
create function public.publish_shifts(p_facility uuid, p_from timestamptz, p_to timestamptz) returns int language plpgsql security definer set search_path = '' as $$
declare v_org uuid; n int;
begin
  select organisation_id into v_org from public.facilities where id = p_facility;
  perform app.need(app.can(v_org,'staff.manage',p_facility) and app.org_writable(v_org));
  update public.shifts set published_at = now() where facility_id = p_facility and published_at is null and canceled_at is null and starts_at >= p_from and starts_at < p_to;
  get diagnostics n = row_count; return n;
end $$;
create function public.decide_time_off(p_id uuid, p_approve boolean) returns void language plpgsql security definer set search_path = '' as $$
declare t public.time_off;
begin
  select * into t from public.time_off where id = p_id for update;
  perform app.need(t.id is not null and app.can_for_member(t.organisation_id,'staff.manage',t.membership_id) and t.membership_id <> app.member_id(t.organisation_id));
  update public.time_off set status = case when p_approve then 'approved' else 'declined' end where id = p_id;
end $$;

create table public.time_entries (like app.base including all, membership_id uuid not null, facility_id uuid not null, clock_in timestamptz not null, clock_out timestamptz, corrected_reason text, approved_at timestamptz, approved_by_name text, check (clock_out > clock_in and clock_out <= clock_in + interval '30 hours'));
create unique index time_entries_open on public.time_entries (membership_id) where clock_out is null;
call app.protect('time_entries','member','(app.can(organisation_id,''staff.manage'',facility_id) or membership_id = app.member_id(organisation_id))',null);
create function public.clock(p_org uuid, p_facility uuid) returns text language plpgsql security definer set search_path = '' as $$
declare v_me uuid := app.member_id(p_org); e public.time_entries;
begin
  perform app.need(v_me is not null); -- allowed even when the plan has lapsed, because people must be paid
  select * into e from public.time_entries where membership_id = v_me and clock_out is null for update;
  if found then update public.time_entries set clock_out = least(now(), e.clock_in + interval '30 hours') where id = e.id; return 'out'; end if;
  perform app.need(app.can(p_org,'schedule.read',p_facility), 'Choose a facility where you work');
  insert into public.time_entries (organisation_id, membership_id, facility_id, clock_in) values (p_org, v_me, p_facility, now()); return 'in';
end $$;
create function public.review_time(p_id uuid, p_in timestamptz, p_out timestamptz, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare e public.time_entries;
begin
  select * into e from public.time_entries where id = p_id for update;
  perform app.need(e.id is not null and app.can(e.organisation_id,'staff.manage',e.facility_id) and e.membership_id <> app.member_id(e.organisation_id));
  if date_trunc('minute',p_in) = date_trunc('minute',e.clock_in) then p_in := e.clock_in; end if;
  if date_trunc('minute',p_out) = date_trunc('minute',e.clock_out) then p_out := e.clock_out; end if;
  if (p_in, p_out) is distinct from (e.clock_in, e.clock_out) then perform app.need(length(btrim(coalesce(p_reason,''))) >= 3, 'Say why the times are changing'); end if;
  perform app.need(p_out is not null, 'This person is still clocked in');
  update public.time_entries set clock_in = p_in, clock_out = p_out, corrected_reason = coalesce(nullif(btrim(p_reason),''), corrected_reason), approved_at = now(), approved_by_name = app.author_name(e.organisation_id) where id = p_id;
end $$;

create table public.handovers (like app.base including all, facility_id uuid not null, on_date date not null, shift text not null, summary jsonb not null, note text, received_at timestamptz, received_by uuid, received_by_name text);
call app.protect('handovers','facility','(app.can(organisation_id,''schedule.read'',facility_id))',null);
create function public.handover_summary(p_facility uuid) returns jsonb language sql stable security invoker set search_path = '' as $$
  with s as (select x.shift, x.shift_date from app.shift_at(p_facility, now()) x), r as (select id, coalesce(preferred_name, first_name) || ' ' || last_name n from public.residents where facility_id = p_facility and status not in ('discharged','deceased'))
  select jsonb_build_object('shift', (select shift from s), 'date', (select shift_date from s),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('who',r.n,'flag',p.flag,'text',p.body) order by p.occurred_at),'[]') from public.progress_notes p join r on r.id = p.resident_id, s where p.shift_date = s.shift_date and p.shift = s.shift and p.flag <> 'routine'),
    'incidents', (select coalesce(jsonb_agg(jsonb_build_object('who',r.n,'text',replace(i.kind,'_',' ')) order by i.occurred_at),'[]') from public.incidents i left join r on r.id = i.resident_id where i.facility_id = p_facility and i.occurred_at > now() - interval '12 hours'),
    'doses', (select coalesce(jsonb_agg(jsonb_build_object('who',r.n,'text',o.drug || ' ' || replace(d.outcome,'_',' ') || coalesce(': ' || d.reason,'')) order by d.charted_at),'[]') from public.dose_records d join public.medication_orders o on o.id = d.order_id join r on r.id = d.resident_id where d.voided_at is null and d.charted_at > now() - interval '12 hours' and (d.outcome not in ('given','self_given') or o.prn)),
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('who',t.resident_name,'text',t.title || coalesce(': ' || t.reason,''))),'[]') from public.facilities f, public.shift_tasks(f.organisation_id) t where f.id = p_facility and t.facility_id = p_facility and t.outcome is distinct from 'done'));
$$;
create function public.sign_handover(p_facility uuid, p_note text) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid; j jsonb; v uuid;
begin
  select organisation_id into v_org from public.facilities where id = p_facility;
  perform app.need(app.can(v_org,'schedule.read',p_facility) and app.org_writable(v_org));
  j := app.handover_full(p_facility);
  insert into public.handovers (organisation_id, facility_id, on_date, shift, summary, note) values (v_org, p_facility, (j ->> 'date')::date, j ->> 'shift', j, nullif(btrim(p_note),'')) returning id into v;
  return v;
end $$;
-- The next shift needs the whole picture, not only what the person leaving was assigned.
create function app.handover_full(p_facility uuid) returns jsonb language sql stable security definer set search_path = '' as $$ select public.handover_summary(p_facility) $$;
create function public.receive_handover(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare h public.handovers;
begin
  select * into h from public.handovers where id = p_id for update;
  perform app.need(h.id is not null and app.can(h.organisation_id,'schedule.read',h.facility_id));
  perform app.need(h.author_id <> (select auth.uid()), 'The person coming on shift receives the handover');
  update public.handovers set received_at = now(), received_by = (select auth.uid()), received_by_name = app.author_name(h.organisation_id) where id = p_id and received_at is null;
end $$;

-- ----------------------------------------------------------------------------- billing and funds
alter table public.organisations add column receipt_prefix text check (receipt_prefix ~ '^[A-Z0-9]{2,6}$');
grant update (receipt_prefix) on public.organisations to authenticated;
create table public.rates (like app.base including all, resident_id uuid not null, payer_type text not null check (payer_type in ('private','medicaid','medicare','ltc_insurance','va','other')), payer_name text not null, label text not null default 'Room and care',
  basis text not null check (basis in ('daily','monthly','once')), cents bigint not null check (cents between 1 and 100000000), bill_when_away boolean not null default false, from_on date not null, to_on date, check (to_on >= from_on));
call app.protect('rates','resident','(app.can(organisation_id,''billing.manage''))','(app.can(organisation_id,''billing.manage''))','resident_id, payer_type, payer_name, label, basis, cents, bill_when_away, from_on, to_on','to_on');
create table public.invoices (like app.base including all, resident_id uuid not null, payer_type text not null, payer_name text not null, month date not null check (extract(day from month) = 1), number text not null, total_cents bigint not null default 0,
  status text not null default 'draft' check (status in ('draft','sent','void')), sent_at timestamptz, due_on date, void_reason text, unique (organisation_id, number));
create unique index invoices_once on public.invoices (resident_id, payer_type, payer_name, month) where status <> 'void';
call app.protect('invoices','org','(app.can(organisation_id,''billing.manage'') or app.family_can(organisation_id, resident_id, ''invoices'') and status = ''sent'')',null);
create table public.invoice_lines (like app.base including all, invoice_id uuid not null references public.invoices on delete restrict, label text not null, quantity numeric not null, unit text not null, unit_cents bigint not null, cents bigint not null);
call app.protect('invoice_lines','org','(exists (select 1 from public.invoices i where i.id = invoice_id))',null);
create table public.payments (like app.base including all, resident_id uuid not null, invoice_id uuid references public.invoices on delete restrict, payer_type text not null, method text not null check (method in ('cash','check','card','ach','medicaid')), reference text, cents bigint not null check (cents > 0),
  received_on date not null, receipt_number text not null, voided_at timestamptz, void_reason text, unique (organisation_id, receipt_number));
call app.protect('payments','org','(app.can(organisation_id,''billing.manage'') or app.family_can(organisation_id, resident_id, ''invoices''))',null);
create table app.counters (organisation_id uuid not null references public.organisations on delete restrict, name text not null, value int not null, primary key (organisation_id, name));
alter table app.counters enable row level security;
create function app.next_number(p_org uuid, p_kind text, p_on date) returns text language plpgsql security definer set search_path = '' as $$
declare n int; v_name text := p_kind || to_char(p_on,'YYYYMM'); v_prefix text;
begin
  insert into app.counters as c values (p_org, v_name, 1) on conflict (organisation_id, name) do update set value = c.value + 1 returning value into n;
  select coalesce(receipt_prefix, upper(left(regexp_replace(name,'[^A-Za-z0-9]','','g') || 'XX',3))) into v_prefix from public.organisations where id = p_org;
  return v_prefix || case p_kind when 'invoice' then '-INV-' else '-' end || to_char(p_on,'YYYYMM') || '-' || lpad(n::text, 4, '0');
end $$;
-- A day is billed when the resident was here at midnight. The day of discharge is not billed.
create function app.days_present(p_resident uuid, p_from date, p_to date, p_away boolean) returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from generate_series(p_from, p_to, interval '1 day') d
  where exists (select 1 from public.resident_stays s join public.facilities f on f.id = s.facility_id
    where s.resident_id = p_resident and (s.status = 'active' or p_away and s.status in ('hospital','leave_of_absence')) and s.from_at < (d.d::date + 1)::timestamp at time zone f.timezone and (s.to_at is null or s.to_at >= (d.d::date + 1)::timestamp at time zone f.timezone));
$$;
create function public.create_invoices(p_org uuid, p_month date) returns int language plpgsql security definer set search_path = '' as $$
declare v_from date := date_trunc('month', p_month); v_to date := date_trunc('month', p_month) + interval '1 month - 1 day'; g record; x public.rates; v_inv uuid; n int := 0; d int; a date; b date; v_cents bigint; v_total bigint;
begin
  perform app.need(app.can(p_org,'billing.manage') and app.org_writable(p_org));
  perform app.need(v_from <= current_date, 'That month has not started');
  perform pg_advisory_xact_lock(hashtextextended(p_org::text, 7));
  for g in select distinct resident_id, payer_type, payer_name from public.rates r where organisation_id = p_org and from_on <= v_to and (to_on is null or to_on >= v_from)
      and not exists (select 1 from public.invoices i where i.resident_id = r.resident_id and i.payer_type = r.payer_type and i.payer_name = r.payer_name and i.month = v_from and i.status <> 'void') loop
    v_inv := null; v_total := 0;
    for x in select * from public.rates where resident_id = g.resident_id and payer_type = g.payer_type and payer_name = g.payer_name and from_on <= v_to and (to_on is null or to_on >= v_from) order by from_on loop
      a := greatest(x.from_on, v_from); b := least(coalesce(x.to_on, v_to), v_to);
      if x.basis = 'once' then continue when x.from_on < v_from; d := 1; v_cents := x.cents;
      else d := app.days_present(x.resident_id, a, b, x.bill_when_away); continue when d = 0;
        v_cents := case x.basis when 'daily' then x.cents * d else round(x.cents::numeric * d / (v_to - v_from + 1)) end; end if;
      if v_inv is null then insert into public.invoices (organisation_id, resident_id, payer_type, payer_name, month, number) values (p_org, g.resident_id, g.payer_type, g.payer_name, v_from, app.next_number(p_org,'invoice',v_from)) returning id into v_inv; n := n + 1; end if;
      insert into public.invoice_lines (organisation_id, invoice_id, label, quantity, unit, unit_cents, cents) values (p_org, v_inv, x.label, d, case x.basis when 'once' then 'item' when 'daily' then 'days' else format('of %s days', v_to - v_from + 1) end, x.cents, v_cents);
      v_total := v_total + v_cents;
    end loop;
    if v_inv is not null then update public.invoices set total_cents = v_total where id = v_inv; end if;
  end loop;
  return n;
end $$;
create function public.invoice_action(p_id uuid, p_action text, p_reason text default null) returns void language plpgsql security definer set search_path = '' as $$
declare i public.invoices;
begin
  select * into i from public.invoices where id = p_id for update;
  perform app.need(i.id is not null and app.can(i.organisation_id,'billing.manage') and app.org_writable(i.organisation_id));
  if p_action = 'send' then perform app.need(i.status = 'draft', 'This invoice was already sent'); update public.invoices set status = 'sent', sent_at = now(), due_on = current_date + 30 where id = p_id;
  elsif p_action = 'void' then
    perform app.need(length(btrim(coalesce(p_reason,''))) >= 3, 'Give a reason');
    perform app.need(not exists (select 1 from public.payments where invoice_id = p_id and voided_at is null), 'This invoice has a payment. Void the payment first');
    update public.invoices set status = 'void', void_reason = btrim(p_reason) where id = p_id;
  else raise exception 'Not allowed' using errcode = '42501'; end if;
end $$;
create function public.record_payment(p_invoice uuid, p_cents bigint, p_method text, p_reference text, p_on date) returns text language plpgsql security definer set search_path = '' as $$
declare i public.invoices; v text; v_paid bigint;
begin
  select * into i from public.invoices where id = p_invoice for update;
  perform app.need(i.id is not null and app.can(i.organisation_id,'billing.manage') and app.org_writable(i.organisation_id));
  perform app.need(i.status = 'sent', 'Send the invoice first'); perform app.need(p_on <= current_date + 1, 'The payment date is in the future');
  select coalesce(sum(cents),0) into v_paid from public.payments where invoice_id = i.id and voided_at is null;
  perform app.need(p_cents > 0 and v_paid + p_cents <= i.total_cents, 'That is more than the balance');
  v := app.next_number(i.organisation_id,'receipt',p_on);
  insert into public.payments (organisation_id, resident_id, invoice_id, payer_type, method, reference, cents, received_on, receipt_number) values (i.organisation_id, i.resident_id, i.id, i.payer_type, p_method, nullif(btrim(p_reference),''), p_cents, p_on, v);
  return v;
end $$;
create function public.void_payment(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare p public.payments;
begin
  select * into p from public.payments where id = p_id for update;
  perform app.need(p.id is not null and app.can(p.organisation_id,'billing.manage') and app.org_writable(p.organisation_id)); perform app.need(p.voided_at is null and length(btrim(coalesce(p_reason,''))) >= 3, 'Give a reason');
  update public.payments set voided_at = now(), void_reason = btrim(p_reason) where id = p_id;
end $$;
create function public.receivables(p_org uuid) returns table (invoice_id uuid, resident_id uuid, resident_name text, number text, month date, payer_type text, payer_name text, status text, due_on date, total_cents bigint, paid_cents bigint)
language sql stable security definer set search_path = '' as $$
  select i.id, r.id, r.first_name || ' ' || r.last_name, i.number, i.month, i.payer_type, i.payer_name, i.status, i.due_on, i.total_cents, coalesce((select sum(p.cents) from public.payments p where p.invoice_id = i.id and p.voided_at is null),0)::bigint
  from public.invoices i join public.residents r on r.id = i.resident_id where i.organisation_id = p_org and app.can(p_org,'billing.manage') order by i.month desc, 3 limit 1000;
$$;

-- Money held for residents. Kept apart from the organisation's own income.
create table public.fund_entries (like app.base including all, resident_id uuid not null, kind text not null check (kind in ('deposit','withdrawal','correction')), cents bigint not null check (cents <> 0), balance_cents bigint not null check (balance_cents >= 0),
  on_date date not null, purpose text not null check (length(btrim(purpose)) >= 3), signed_by text not null check (length(btrim(signed_by)) >= 2), receipt_number text not null, unique (organisation_id, receipt_number));
call app.protect('fund_entries','resident','(app.can(organisation_id,''billing.manage'') or app.family_can(organisation_id, resident_id, ''invoices''))',null);
create trigger signed before update or delete on public.fund_entries for each row execute function app.refuse_signed_change();
create function public.move_funds(p_resident uuid, p_kind text, p_cents bigint, p_on date, p_purpose text, p_signed_by text) returns text language plpgsql security definer set search_path = '' as $$
declare r public.residents; v_old bigint; v_change bigint; v text;
begin
  select * into r from public.residents where id = p_resident for update;
  perform app.need(r.id is not null and app.can(r.organisation_id,'billing.manage') and app.org_writable(r.organisation_id));
  perform app.need(p_kind in ('deposit','withdrawal','correction') and p_cents <> 0 and (p_kind = 'correction' or p_cents > 0) and p_on <= current_date + 1, 'Check the amount and date');
  select coalesce(sum(cents),0) into v_old from public.fund_entries where resident_id = r.id;
  v_change := case p_kind when 'withdrawal' then -p_cents else p_cents end;
  perform app.need(v_old + v_change >= 0, 'There is not enough money in this resident''s account');
  v := app.next_number(r.organisation_id,'receipt',p_on);
  insert into public.fund_entries (organisation_id, resident_id, kind, cents, balance_cents, on_date, purpose, signed_by, receipt_number) values (r.organisation_id, r.id, p_kind, v_change, v_old + v_change, p_on, p_purpose, p_signed_by, v);
  return v;
end $$;

-- ------------------------------------------------------------------------------------ compliance
create table public.drills (like app.base including all, facility_id uuid not null, kind text not null check (kind in ('partial','full')), held_at timestamptz not null, seconds int not null check (seconds between 1 and 7200), led_by text not null, residents_present text not null, staff_present text not null, notes text);
call app.protect('drills','facility','compliance.read','compliance.manage','facility_id, kind, held_at, seconds, led_by, residents_present, staff_present, notes');
create table public.action_plans (like app.base including all, facility_id uuid not null, issue text not null check (length(btrim(issue)) >= 5), plan text not null check (length(btrim(plan)) >= 5), owner text not null, due_on date not null, evidence text, closed_on date);
call app.protect('action_plans','facility','compliance.read','compliance.manage','facility_id, issue, plan, owner, due_on','evidence, closed_on');
create function public.compliance_gaps(p_org uuid) returns table (facility_id uuid, facility_name text, area text, item text, due_on date, overdue boolean, link text)
language sql stable security definer set search_path = '' as $$
  with f as (select x.id, x.name, (now() at time zone x.timezone)::date today, x.created_at from public.facilities x where x.organisation_id = p_org and x.archived_at is null and app.can(p_org,'compliance.read',x.id)),
  r as (select r.*, coalesce(r.preferred_name, r.first_name) || ' ' || r.last_name n, f.name fname, f.today from public.residents r join f on f.id = r.facility_id where r.status in ('active','hospital','leave_of_absence')),
  gaps as (
    select r.facility_id fid, 'Care plans' area, r.n || ': no care plan in use' item, coalesce(r.admitted_on, r.created_at::date) + 30 due, '/app/residents/' || r.id || '/care' link from r where not exists (select 1 from public.care_plans p where p.resident_id = r.id and p.status = 'active')
    union all select r.facility_id, 'Care plans', r.n || ': care plan review', p.review_due, '/app/residents/' || r.id || '/care' from r join public.care_plans p on p.resident_id = r.id and p.status = 'active' where p.review_due <= r.today + 30
    union all select r.facility_id, 'Care plans', r.n || ': care plan needs the resident''s or representative''s signature', p.activated_at::date, '/app/residents/' || r.id || '/care' from r join public.care_plans p on p.resident_id = r.id and p.status = 'active'
      where not exists (select 1 from public.signatures s where s.subject_id = p.id and s.signer_role in ('resident','representative','family'))
    union all select r.facility_id, 'Assessments', r.n || ': ' || replace(a.kind,'_',' ') || ' assessment', a.next_due, '/app/residents/' || r.id || '/care' from r join lateral (select distinct on (kind) kind, next_due from public.assessments where resident_id = r.id order by kind, created_at desc) a on a.next_due <= r.today + 14
    union all select r.facility_id, 'Documents', r.n || ': missing ' || replace(c,'_',' '), null::date, '/app/residents/' || r.id || '/documents' from r join public.organisations o on o.id = r.organisation_id cross join lateral unnest(o.required_documents) c
      where c not in ('care_plan','code_status') and not exists (select 1 from public.documents d where d.resident_id = r.id and d.category = c and d.removed_at is null)
    union all select r.facility_id, 'Documents', r.n || ': code status is not recorded', null, '/app/residents/' || r.id || '/profile' from r join public.organisations o on o.id = r.organisation_id where 'code_status' = any (o.required_documents) and r.code_status = 'unknown'
    union all select r.facility_id, 'Documents', r.n || ': ' || d.title || ' expires', d.expires_on, '/app/residents/' || r.id || '/documents' from r join public.documents d on d.resident_id = r.id and d.removed_at is null and d.expires_on <= r.today + 30
    union all select f.id, 'Staff', m.display_name || ': ' || c.kind, c.expires_on, '/app/staff/' || m.id from f join public.memberships m on m.organisation_id = p_org and m.status = 'active' and (m.all_facilities or f.id = any (m.facility_ids)) join public.credentials c on c.membership_id = m.id and c.removed_at is null and c.expires_on <= f.today + 60
    union all select f.id, 'Drills', 'Partial evacuation drill', (coalesce((select max(held_at) from public.drills d where d.facility_id = f.id), f.created_at) + interval '2 months')::date, '/app/compliance' from f where coalesce((select max(held_at) from public.drills d where d.facility_id = f.id), f.created_at) + interval '2 months' <= f.today + 14
    union all select f.id, 'Drills', 'Full evacuation drill for ' || extract(year from f.today), make_date(extract(year from f.today)::int, 12, 31), '/app/compliance' from f where extract(month from f.today) >= 10 and not exists (select 1 from public.drills d where d.facility_id = f.id and d.kind = 'full' and extract(year from d.held_at) = extract(year from f.today))
    union all select i.facility_id, 'Incidents', 'Open incident: ' || replace(i.kind,'_',' '), i.created_at::date + 7, '/app/incidents/' || i.id from public.incidents i join f on f.id = i.facility_id where i.status = 'open'
    union all select d.facility_id, 'Nurse delegation', m.display_name || ': supervision for ' || replace(d.task,'_',' '), d.next_visit_due, '/app/delegation' from public.delegations d join f on f.id = d.facility_id join public.memberships m on m.id = d.membership_id where d.rescinded_at is null and d.next_visit_due <= f.today + 14
    union all select a.facility_id, 'Corrective plans', a.issue, a.due_on, '/app/compliance' from public.action_plans a join f on f.id = a.facility_id where a.closed_on is null)
  select f.id, f.name, g.area, g.item, g.due, g.due is null or g.due < f.today, g.link from gaps g join f on f.id = g.fid order by 6 desc, g.due nulls first, g.item;
$$;

-- --------------------------------------------------------------------------------- intake and tours
alter table public.facilities add column public_slug text unique check (public_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(public_slug) between 3 and 60), add column public_intro text check (length(public_intro) <= 1500), add column public_phone text, add column beds_open boolean not null default false;
grant update (public_slug, public_intro, public_phone, beds_open) on public.facilities to authenticated;
create table public.inquiries (like app.base including all, facility_id uuid not null, person_name text not null check (length(btrim(person_name)) between 2 and 160), contact_name text not null, phone text, email text, source text not null check (source in ('website','phone','hospital','case_manager','referral','other')),
  stage text not null default 'new' check (stage in ('new','tour','assessment','offer','admitted','lost')), tour_at timestamptz, notes text check (length(notes) <= 5000), lost_reason text, resident_id uuid, check (stage <> 'lost' or length(btrim(coalesce(lost_reason,''))) >= 3), check (phone is not null or email is not null));
call app.protect('inquiries','facility','inquiry.manage','inquiry.manage','facility_id, person_name, contact_name, phone, email, source, notes','stage, tour_at, notes, lost_reason');
create function public.admit_inquiry(p_id uuid, p_first text, p_last text) returns uuid language plpgsql security definer set search_path = '' as $$
declare i public.inquiries; v uuid;
begin
  select * into i from public.inquiries where id = p_id for update;
  perform app.need(i.id is not null and app.can(i.organisation_id,'inquiry.manage',i.facility_id) and app.can(i.organisation_id,'resident.create',i.facility_id) and app.org_writable(i.organisation_id));
  perform app.need(i.stage not in ('admitted','lost'), 'This inquiry is finished');
  insert into public.residents (organisation_id, facility_id, first_name, last_name, status) values (i.organisation_id, i.facility_id, p_first, p_last, 'pre_admission') returning id into v;
  insert into public.resident_contacts (organisation_id, resident_id, name, relationship, phone, email) values (i.organisation_id, v, i.contact_name, 'Contact from inquiry', i.phone, i.email);
  update public.inquiries set stage = 'admitted', resident_id = v where id = p_id;
  return v;
end $$;
create function public.public_facility(p_slug text) returns table (name text, city text, state text, intro text, phone text, beds_open boolean) language sql stable security definer set search_path = '' as $$
  select f.name, f.city, f.state, f.public_intro, f.public_phone, f.beds_open from public.facilities f join public.organisations o on o.id = f.organisation_id where f.public_slug = p_slug and f.archived_at is null and o.status = 'active';
$$;
create function public.request_tour(p_slug text, p_contact text, p_phone text, p_email text, p_message text) returns void language plpgsql security definer set search_path = '' as $$
declare f public.facilities;
begin
  select * into f from public.facilities where public_slug = p_slug and archived_at is null;
  perform app.need(f.id is not null, 'This page is no longer available');
  perform app.need((select count(*) from public.inquiries where facility_id = f.id and source = 'website' and created_at > now() - interval '1 hour') < 20, 'Too many requests. Please call instead');
  perform app.need(length(btrim(p_contact)) between 2 and 160 and length(coalesce(p_message,'')) <= 2000 and length(coalesce(p_phone,'')) <= 40 and length(coalesce(p_email,'')) <= 254, 'Check your entries');
  insert into public.inquiries (organisation_id, facility_id, person_name, contact_name, phone, email, source, notes, author_name) values (f.organisation_id, f.id, 'Not given yet', btrim(p_contact), nullif(btrim(p_phone),''), nullif(btrim(p_email),''), 'website', nullif(btrim(p_message),''), 'Website visitor');
end $$;
grant execute on function public.public_facility(text), public.request_tour(text,text,text,text,text) to anon, authenticated;

-- ------------------------------------------------------------------------ family updates, messages
alter table public.invitations add column family_resident_id uuid references public.residents on delete restrict, add column family_relationship text, add column family_categories text[], add column family_consent_by text;
create function public.invite_family(p_resident uuid, p_email text, p_relationship text, p_categories text[], p_consent_by text) returns text language plpgsql security definer set search_path = '' as $$
declare r public.residents; v_email text := lower(btrim(p_email)); v_role uuid; v_member uuid; v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  select * into r from public.residents where id = p_resident;
  perform app.need(app.can_for_resident(r.organisation_id,'family.share',r.id) and app.org_writable(r.organisation_id));
  perform app.need(length(btrim(coalesce(p_consent_by,''))) >= 2, 'Say who gave permission to share');
  select id into v_role from public.roles where key = 'family_member' and organisation_id is null;
  perform app.need(not exists (select 1 from public.memberships where organisation_id = r.organisation_id and lower(email) = v_email and role_id <> v_role), 'This person already works here with the same email');
  select id into v_member from public.memberships where organisation_id = r.organisation_id and lower(email) = v_email;
  if found then
    insert into public.family_access (organisation_id, resident_id, membership_id, relationship, categories, consent_by) values (r.organisation_id, r.id, v_member, p_relationship, p_categories, p_consent_by); return null;
  end if;
  update public.invitations set revoked_at = now() where organisation_id = r.organisation_id and email = v_email and accepted_at is null and revoked_at is null;
  insert into public.invitations (organisation_id, email, role_id, token_hash, invited_by, family_resident_id, family_relationship, family_categories, family_consent_by)
    values (r.organisation_id, v_email, v_role, encode(sha256(convert_to(v_token,'UTF8')),'hex'), (select auth.uid()), r.id, p_relationship, p_categories, p_consent_by);
  return v_token;
exception when unique_violation then raise exception 'This person already has access' using errcode = '23514';
end $$;
create function app.grant_family() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.accepted_at is not null and old.accepted_at is null and new.family_resident_id is not null then
    insert into public.family_access (organisation_id, resident_id, membership_id, relationship, categories, consent_by)
      select new.organisation_id, new.family_resident_id, m.id, new.family_relationship, new.family_categories, new.family_consent_by from public.memberships m where m.organisation_id = new.organisation_id and m.user_id = (select auth.uid());
  end if;
  return null;
end $$;
create trigger grant_family after update on public.invitations for each row execute function app.grant_family();
create table public.family_updates (like app.base including all, resident_id uuid not null, body text not null check (length(btrim(body)) between 3 and 5000));
call app.protect('family_updates','resident','(app.can_for_resident(organisation_id,''family.share'',resident_id) or app.family_can(organisation_id,resident_id,''updates''))','family.share','resident_id, body');
create table public.messages (like app.base including all, facility_id uuid not null, resident_id uuid, urgent boolean not null default false, body text not null check (length(btrim(body)) between 1 and 4000)); -- with a resident: the family's thread. Without: the team's.
call app.protect('messages','facility','(case when resident_id is null then app.can(organisation_id,''message.use'',facility_id) else app.can_for_resident(organisation_id,''family.share'',resident_id) or app.family_can(organisation_id,resident_id,''messages'') end)',
  '(case when resident_id is null then app.can(organisation_id,''message.use'',facility_id) else app.can_for_resident(organisation_id,''family.share'',resident_id) or app.family_can(organisation_id,resident_id,''messages'') end)','facility_id, resident_id, urgent, body');
create table public.message_reads (organisation_id uuid not null references public.organisations on delete restrict, message_id uuid not null references public.messages on delete restrict, membership_id uuid not null, reader_name text not null, read_at timestamptz not null default now(), primary key (message_id, membership_id));
create trigger audit after insert on public.message_reads for each row execute function app.audit_row();
alter table public.message_reads enable row level security; revoke all on public.message_reads from anon, authenticated; grant select on public.message_reads to authenticated;
create policy read on public.message_reads for select to authenticated using (exists (select 1 from public.messages m where m.id = message_id));
create function public.mark_read(p_org uuid, p_facility uuid, p_resident uuid default null) returns void language sql security definer set search_path = '' as $$
  insert into public.message_reads (organisation_id, message_id, membership_id, reader_name)
    select m.organisation_id, m.id, app.member_id(p_org), app.author_name(p_org) from public.messages m where m.organisation_id = p_org and m.facility_id = p_facility and m.resident_id is not distinct from p_resident and m.author_id <> (select auth.uid()) and m.created_at > now() - interval '60 days'
      and case when p_resident is null then app.can(p_org,'message.use',p_facility) else app.can_for_resident(p_org,'family.share',p_resident) or app.family_can(p_org,p_resident,'messages') end
  on conflict do nothing;
$$;
create function public.family_home(p_org uuid) returns table (resident_id uuid, resident_name text, facility_id uuid, facility_name text, timezone text, categories text[]) language sql stable security definer set search_path = '' as $$
  select r.id, coalesce(r.preferred_name, r.first_name) || ' ' || r.last_name, f.id, f.name, f.timezone, a.categories from public.family_access a join public.residents r on r.id = a.resident_id join public.facilities f on f.id = r.facility_id
  where a.organisation_id = p_org and a.membership_id = app.member_id(p_org) and a.ended_at is null order by 2;
$$;
drop policy read on public.documents;
create policy read on public.documents for select to authenticated using (case
  when resident_id is not null then app.can_for_resident(organisation_id,'resident.read',resident_id) or shared_family and removed_at is null and app.family_can(organisation_id,resident_id,'documents')
  when membership_id is not null then app.can_for_member(organisation_id,'staff.manage',membership_id) or membership_id = app.member_id(organisation_id) else app.can(organisation_id,'document.manage',facility_id) end);
create function public.open_document(p_id uuid) returns table (file_name text, mime text, base64 text) language plpgsql security definer set search_path = '' as $$
declare d public.documents;
begin
  select * into d from public.documents where id = p_id;
  if d.id is null or not (case when d.resident_id is not null then app.can_for_resident(d.organisation_id,'resident.read',d.resident_id) or d.shared_family and d.removed_at is null and app.family_can(d.organisation_id,d.resident_id,'documents')
    when d.membership_id is not null then app.can_for_member(d.organisation_id,'staff.manage',d.membership_id) or d.membership_id = app.member_id(d.organisation_id) else app.can(d.organisation_id,'document.manage',d.facility_id) end) then return; end if;
  perform app.write_audit(d.organisation_id,'view','documents',d.id::text,null,null);
  return query select d.file_name, d.mime, replace(encode(f.data,'base64'), E'\n', '') from app.document_files f where f.document_id = d.id;
end $$;
create function public.sign_record(p_subject text, p_id uuid, p_name text, p_role text) returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_resident uuid; v_hash text; v_portal boolean; h jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
begin
  if p_subject = 'care_plan' then select organisation_id, resident_id, content_hash into v_org, v_resident, v_hash from public.care_plans where id = p_id and status = 'active';
  elsif p_subject = 'document' then select organisation_id, resident_id, sha256 into v_org, v_resident, v_hash from public.documents where id = p_id and removed_at is null; end if;
  perform app.need(v_resident is not null, 'There is nothing to sign here');
  v_portal := app.family_can(v_org, v_resident, 'documents');
  perform app.need(app.org_writable(v_org) and (v_portal and p_subject = 'document' and exists (select 1 from public.documents where id = p_id and shared_family and family_must_sign) or app.can_for_resident(v_org,'care.plan',v_resident)));
  insert into public.signatures (organisation_id, resident_id, subject, subject_id, signer_name, signer_role, method, statement, content_hash, ip, user_agent)
    values (v_org, v_resident, p_subject, p_id, btrim(p_name), case when v_portal then 'family' else p_role end, case when v_portal then 'portal' else 'in_person' end,
      case when v_portal then 'I have read this document and I am signing it electronically.' else 'Signed on this device in front of the staff member named here.' end, v_hash, left(h ->> 'x-caresync-client-ip',64), left(h ->> 'x-caresync-user-agent',400));
end $$;
drop policy read on public.signatures;
create policy read on public.signatures for select to authenticated using (app.can_for_resident(organisation_id,'resident.read',resident_id) or subject = 'document' and app.family_can(organisation_id,resident_id,'documents'));

-- ------------------------------------------------------------------------------------- home visits
create table public.visits (like app.base including all, facility_id uuid not null, resident_id uuid not null, membership_id uuid not null, service text not null check (length(btrim(service)) >= 2), starts_at timestamptz not null, ends_at timestamptz not null check (ends_at > starts_at),
  in_at timestamptz, in_lat numeric check (in_lat between -90 and 90), in_lng numeric check (in_lng between -180 and 180), in_method text check (in_method in ('location','no_location','manual')), out_at timestamptz check (out_at > in_at), out_lat numeric check (out_lat between -90 and 90), out_lng numeric check (out_lng between -180 and 180),
  notes text, exception_reason text, approved_at timestamptz, approved_by_name text, canceled_at timestamptz);
call app.protect('visits','facility','(app.can(organisation_id,''visit.manage'',facility_id) or membership_id = app.member_id(organisation_id))','visit.manage','facility_id, resident_id, membership_id, service, starts_at, ends_at','canceled_at');
create function public.visit_check(p_id uuid, p_lat numeric, p_lng numeric, p_notes text default null) returns text language plpgsql security definer set search_path = '' as $$
declare v public.visits;
begin
  select * into v from public.visits where id = p_id for update;
  perform app.need(v.id is not null and v.membership_id = app.member_id(v.organisation_id) and v.canceled_at is null);
  if v.in_at is null then
    perform app.need(now() between v.starts_at - interval '2 hours' and v.ends_at + interval '4 hours', 'This visit is not today');
    update public.visits set in_at = now(), in_lat = p_lat, in_lng = p_lng, in_method = case when p_lat is null then 'no_location' else 'location' end where id = p_id; return 'in';
  end if;
  perform app.need(v.out_at is null, 'This visit is already finished');
  update public.visits set out_at = now(), out_lat = p_lat, out_lng = p_lng, notes = nullif(btrim(p_notes),'') where id = p_id; return 'out';
end $$;
create function app.visit_exception(v public.visits) returns text language sql stable set search_path = '' as $$
  select case when v.canceled_at is not null then null when v.in_at is null and now() > v.ends_at then 'Missed' when v.in_at > v.starts_at + interval '15 minutes' then 'Late start' when v.in_method = 'manual' then 'Entered by hand' when v.in_method = 'no_location' or v.out_at is not null and v.out_lat is null then 'No location'
    when v.out_at is not null and abs(extract(epoch from (v.out_at - v.in_at) - (v.ends_at - v.starts_at))) > 900 then 'Length differs' end;
$$;
create function public.visit_list(p_org uuid, p_from timestamptz, p_to timestamptz) returns table (id uuid, client text, caregiver text, service text, timezone text, starts_at timestamptz, ends_at timestamptz, in_at timestamptz, out_at timestamptz, in_lat numeric, in_lng numeric, out_lat numeric, out_lng numeric, notes text, problem text, exception_reason text, approved_at timestamptz, mine boolean)
language sql stable security definer set search_path = '' as $$
  select v.id, r.first_name || ' ' || r.last_name, m.display_name, v.service, f.timezone, v.starts_at, v.ends_at, v.in_at, v.out_at, v.in_lat, v.in_lng, v.out_lat, v.out_lng, v.notes, app.visit_exception(v), v.exception_reason, v.approved_at, m.id = app.member_id(p_org)
  from public.visits v join public.residents r on r.id = v.resident_id join public.memberships m on m.id = v.membership_id join public.facilities f on f.id = v.facility_id
  where v.organisation_id = p_org and v.canceled_at is null and v.starts_at >= p_from and v.starts_at < p_to and (app.can(p_org,'visit.manage',v.facility_id) or m.id = app.member_id(p_org)) order by v.starts_at limit 1000;
$$;
create function public.approve_visit(p_id uuid, p_reason text, p_in timestamptz default null, p_out timestamptz default null) returns void language plpgsql security definer set search_path = '' as $$
declare v public.visits;
begin
  select * into v from public.visits where id = p_id for update;
  perform app.need(v.id is not null and app.can(v.organisation_id,'visit.manage',v.facility_id) and app.org_writable(v.organisation_id) and v.membership_id <> app.member_id(v.organisation_id));
  if p_in is not null and p_in is distinct from v.in_at or p_out is not null and p_out is distinct from v.out_at then
    perform app.need(length(btrim(coalesce(p_reason,''))) >= 5, 'Say why the times are entered by hand');
    update public.visits set in_at = coalesce(p_in, in_at), out_at = coalesce(p_out, out_at), in_method = 'manual' where id = p_id returning * into v;
  end if;
  perform app.need(v.in_at is not null and v.out_at is not null, 'The visit needs a start and an end first');
  perform app.need(app.visit_exception(v) is null or length(btrim(coalesce(p_reason,''))) >= 5, 'Give a reason for the exception');
  update public.visits set approved_at = now(), approved_by_name = app.author_name(v.organisation_id), exception_reason = nullif(btrim(p_reason),'') where id = p_id;
end $$;

-- ----------------------------------------------------------------------------------------- reports
create function app.missed_doses(p_org uuid, p_from date, p_to date) returns bigint language sql stable security definer set search_path = '' as $$ select count(*) from app.doses(p_org, p_from, least(p_to, current_date + 1), null, null) x where x.state = 'late' $$;
grant execute on function app.missed_doses(uuid,date,date) to authenticated;
create function public.report_summary(p_org uuid, p_from date, p_to date) returns jsonb language sql stable security invoker set search_path = '' as $$
  select case when app.holds(p_org,'report.read') and p_to >= p_from and p_to - p_from <= 370 then jsonb_build_object(
    'doses', (select coalesce(jsonb_object_agg(k, c),'{}') from (select case when outcome = 'given' and abs(extract(epoch from charted_at - scheduled_at)) > g.med_window_minutes * 60 then 'late' else outcome end k, count(*) c from public.dose_records d join public.organisations g on g.id = d.organisation_id where d.organisation_id = p_org and d.voided_at is null and d.scheduled_at >= p_from and d.scheduled_at < p_to + 1 group by 1) x),
    'missed', (case when p_to - p_from <= 31 then app.missed_doses(p_org, p_from, p_to) end),
    'as_needed', (select count(*) from public.dose_records where organisation_id = p_org and voided_at is null and scheduled_at is null and charted_at >= p_from and charted_at < p_to + 1),
    'incidents', (select coalesce(jsonb_object_agg(kind, c),'{}') from (select kind, count(*) c from public.incidents where organisation_id = p_org and occurred_at >= p_from and occurred_at < p_to + 1 group by 1) x),
    'vitals_out', (select count(*) from public.vital_readings v join public.vital_sets s on s.id = v.set_id where s.organisation_id = p_org and s.voided_at is null and v.out_of_range and s.taken_at >= p_from and s.taken_at < p_to + 1),
    'tasks', (select coalesce(jsonb_object_agg(outcome, c),'{}') from (select outcome, count(*) c from public.task_completions where organisation_id = p_org and on_date between p_from and p_to group by 1) x),
    'admissions', (select count(*) from public.residents where organisation_id = p_org and admitted_on between p_from and p_to), 'discharges', (select count(*) from public.residents where organisation_id = p_org and discharged_on between p_from and p_to),
    'hours', (select coalesce(round(sum(extract(epoch from clock_out - clock_in))/3600,1),0) from public.time_entries where organisation_id = p_org and clock_out is not null and clock_in >= p_from and clock_in < p_to + 1),
    'income', (select coalesce(jsonb_object_agg(payer_type, c),'{}') from (select payer_type, sum(cents) c from public.payments where organisation_id = p_org and voided_at is null and received_on between p_from and p_to group by 1) x)) end;
$$;
-- ------------------------------------------------------------------------------------------ forms
create table public.form_templates (like app.base including all, title text not null check (length(btrim(title)) >= 3), about text not null check (about in ('resident','facility')), fields jsonb not null check (jsonb_typeof(fields) = 'array' and jsonb_array_length(fields) between 1 and 60), retired_at timestamptz);
call app.protect('form_templates','org','(app.holds(organisation_id,''message.use''))','(app.can(organisation_id,''organisation.update''))','title, about, fields','retired_at');
create table public.form_entries (like app.base including all, template_id uuid not null, facility_id uuid not null, resident_id uuid, answers jsonb not null check (jsonb_typeof(answers) = 'array'), signer_name text not null check (length(btrim(signer_name)) >= 2), foreign key (organisation_id, template_id) references public.form_templates (organisation_id, id) on delete restrict);
call app.protect('form_entries','facility','(case when resident_id is null then app.can(organisation_id,''message.use'',facility_id) or app.can(organisation_id,''compliance.read'',facility_id) else app.can_for_resident(organisation_id,''resident.read'',resident_id) end)',
  '(case when resident_id is null then app.can(organisation_id,''message.use'',facility_id) else app.can_for_resident(organisation_id,''note.create'',resident_id) and app.resident_open(resident_id, 3) end)','template_id, facility_id, resident_id, answers, signer_name');

-- Coworkers' names for schedules, delegations and signatures. No contact details, and only people who share a home.
create function public.team(p_org uuid) returns table (id uuid, user_id uuid, display_name text, role_key text, status text, all_facilities boolean, facility_ids uuid[]) language sql stable security definer set search_path = '' as $$
  select m.id, m.user_id, m.display_name, r.key, m.status, m.all_facilities, m.facility_ids from public.memberships m join public.roles r on r.id = m.role_id join public.memberships me on me.id = app.member_id(p_org)
  where m.organisation_id = p_org and (app.holds(p_org,'message.use') or app.holds(p_org,'compliance.read'))
    and (case when r.key = 'family_member' then exists (select 1 from public.family_access a where a.membership_id = m.id and app.can_for_resident(p_org,'family.share',a.resident_id)) else m.all_facilities or me.all_facilities or m.facility_ids && me.facility_ids end)
  order by m.display_name;
$$;
-- Every spreadsheet download is written to the audit log.
create function public.log_download(p_org uuid, p_kind text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.need(app.holds(p_org,'report.read') or app.holds(p_org,'billing.manage') or app.holds(p_org,'staff.manage'));
  perform app.write_audit(p_org,'view','download_' || left(p_kind,40),null,null,null);
end $$;
-- The app checks this to know whether the database is up to date.
create function public.schema_version() returns text language sql immutable set search_path = '' as $$ select '20261224000900' $$;
-- Each message, note or reading typed without a connection carries its own key, so sending it twice saves it once.
alter table public.progress_notes add column client_key uuid;
create unique index progress_notes_client_key on public.progress_notes (author_id, client_key) where client_key is not null;
grant insert (client_key) on public.progress_notes to authenticated;

call app.expose('save_shift','shift_action','publish_shifts','decide_time_off','clock','review_time','handover_summary','sign_handover','receive_handover','create_invoices','invoice_action','record_payment','void_payment','receivables','move_funds',
  'compliance_gaps','admit_inquiry','invite_family','mark_read','family_home','open_document','sign_record','visit_check','visit_list','approve_visit','report_summary','log_download','team','schema_version');

-- ===== 20261225001000_local_dates.sql =====
-- Dates follow the home's own clock. The server runs on UTC, so in the evening on the West Coast it is already tomorrow there:
-- a task added at 6 PM stayed hidden until the next day, and a discharge or delegation was dated a day late.
create function app.local_date(p_facility uuid) returns date language sql stable security definer set search_path = '' as $$
  select (now() at time zone f.timezone)::date from public.facilities f where f.id = p_facility;
$$;

create or replace function app.resident_status_rules() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_left constant text[] := '{discharged,deceased}';
begin
  if new.status = any (v_left) then
    if tg_op = 'UPDATE' and old.status = any (v_left) then
      raise exception 'This record is closed. Readmit the resident to change it' using errcode = '23514';
    end if;
    new.discharged_on := coalesce(new.discharged_on, app.local_date(new.facility_id));
  else
    new.discharged_on := null;
  end if;
  return new;
end $$;

-- A new task counts from the current shift, including a night shift that began yesterday.
create function app.task_start() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.start_on := least(new.start_on, (select s.shift_date from app.shift_at(new.facility_id, now()) s));
  return new;
end $$;
create trigger b_start before insert on public.tasks for each row execute function app.task_start();
update public.tasks t set start_on = app.local_date(t.facility_id) where t.start_on > app.local_date(t.facility_id);

create function app.delegation_start() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.started_on := app.local_date(new.facility_id);
  perform app.need(new.next_visit_due <= app.visit_limit(new.task, new.started_on, new.started_on), case when new.task = 'insulin' then 'Insulin needs a visit within two weeks' else 'The next visit must be within 90 days' end);
  return new;
end $$;
create trigger b_start before insert on public.delegations for each row execute function app.delegation_start();

revoke execute on function app.local_date(uuid), app.task_start(), app.delegation_start() from public, anon, authenticated;
create or replace function public.schema_version() returns text language sql immutable set search_path = '' as $$ select '20261225001000' $$;

-- Tell the Supabase CLI that these steps are done, so that later updates start from here.
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261222000100', 'tenancy'),
  ('20261222000200', 'access_control'),
  ('20261222000300', 'audit'),
  ('20261222000400', 'functions'),
  ('20261222000500', 'sales_leads'),
  ('20261222000600', 'onboarding_billing'),
  ('20261223000700', 'clinical'),
  ('20261224000800', 'care_and_medications'),
  ('20261224000900', 'operations'),
  ('20261225001000', 'local_dates')
on conflict (version) do nothing;

commit;

select 'CareSync is set up' as result, count(*) as tables from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE';
