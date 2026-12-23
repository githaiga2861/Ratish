-- CareSync update: local_dates. For a project that is already set up.
-- Paste this whole file into the SQL editor and press Run, once. Either all of it is applied or none of it.
-- Made by scripts/build-setup-sql.mjs, so don't edit it by hand.

begin;

do $$ begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261225001000') then
    raise exception 'This update is already in place. Nothing was changed.';
  elsif not exists (select 1 from supabase_migrations.schema_migrations where version = '20261224000900') then
    raise exception 'An earlier CareSync update is missing. Run that one first. Nothing was changed.';
  end if;
end $$;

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

insert into supabase_migrations.schema_migrations (version, name) values ('20261225001000', 'local_dates');

commit;

select 'CareSync update is in place: local_dates' as result;
