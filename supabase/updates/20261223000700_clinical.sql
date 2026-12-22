-- CareSync update: clinical. For a project that is already set up.
-- Paste this whole file into the SQL editor and press Run, once. Either all of it is applied or none of it.
-- Made by scripts/build-setup-sql.mjs, so don't edit it by hand.

begin;

do $$ begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261223000700') then
    raise exception 'This update is already in place. Nothing was changed.';
  elsif not exists (select 1 from supabase_migrations.schema_migrations where version = '20261222000600') then
    raise exception 'An earlier CareSync update is missing. Run that one first. Nothing was changed.';
  end if;
end $$;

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

insert into supabase_migrations.schema_migrations (version, name) values ('20261223000700', 'clinical');

commit;

select 'CareSync update is in place: clinical' as result;
