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
  ('20261223000700', 'clinical')
on conflict (version) do nothing;

commit;

select 'CareSync is set up' as result, count(*) as tables from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE';
