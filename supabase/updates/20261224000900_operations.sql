-- CareSync update: operations. For a project that is already set up.
-- Paste this whole file into the SQL editor and press Run, once. Either all of it is applied or none of it.
-- Made by scripts/build-setup-sql.mjs, so don't edit it by hand.

begin;

do $$ begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261224000900') then
    raise exception 'This update is already in place. Nothing was changed.';
  elsif not exists (select 1 from supabase_migrations.schema_migrations where version = '20261224000800') then
    raise exception 'An earlier CareSync update is missing. Run that one first. Nothing was changed.';
  end if;
end $$;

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

insert into supabase_migrations.schema_migrations (version, name) values ('20261224000900', 'operations');

commit;

select 'CareSync update is in place: operations' as result;
