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
