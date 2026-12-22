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
