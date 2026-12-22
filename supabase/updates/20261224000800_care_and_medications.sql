-- CareSync update: care_and_medications. For a project that is already set up.
-- Paste this whole file into the SQL editor and press Run, once. Either all of it is applied or none of it.
-- Made by scripts/build-setup-sql.mjs, so don't edit it by hand.

begin;

do $$ begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261224000800') then
    raise exception 'This update is already in place. Nothing was changed.';
  elsif not exists (select 1 from supabase_migrations.schema_migrations where version = '20261223000700') then
    raise exception 'An earlier CareSync update is missing. Run that one first. Nothing was changed.';
  end if;
end $$;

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

insert into supabase_migrations.schema_migrations (version, name) values ('20261224000800', 'care_and_medications');

commit;

select 'CareSync update is in place: care_and_medications' as result;
