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
