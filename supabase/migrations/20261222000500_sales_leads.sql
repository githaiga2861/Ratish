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
