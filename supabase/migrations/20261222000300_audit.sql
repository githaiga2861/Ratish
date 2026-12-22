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
