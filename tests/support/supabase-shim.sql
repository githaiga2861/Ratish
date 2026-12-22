-- TEST ONLY. The parts of a Supabase database that our migrations rely on, for running tests on plain Postgres.
-- It copies Supabase's permissive default grants on purpose, so the tests prove that we take them away.
do $$ declare r text; begin
  foreach r in array array['anon','authenticated','service_role','supabase_auth_admin'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I nologin', r); end if;
  end loop;
end $$;
alter role service_role bypassrls;
do $$ begin if not exists (select 1 from pg_roles where rolname = 'sql_editor') then create role sql_editor nologin bypassrls; end if; end $$;
do $$ begin execute format('grant create on database %I to sql_editor', current_database()); end $$;
grant all on schema public to sql_editor with grant option;
create schema extensions; create extension pgcrypto schema extensions;
create schema auth;
grant usage on schema auth, extensions to sql_editor;
grant usage on schema auth, public to anon, authenticated, service_role;
create table auth.users (instance_id uuid, id uuid primary key, aud text, role text, email text unique, encrypted_password text,
  email_confirmed_at timestamptz, raw_app_meta_data jsonb, raw_user_meta_data jsonb, created_at timestamptz, updated_at timestamptz,
  confirmation_token text, email_change text, email_change_token_new text, recovery_token text);
create table auth.identities (id uuid primary key, user_id uuid references auth.users, provider_id text, identity_data jsonb,
  provider text, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz);
create table auth.mfa_factors (id uuid primary key, user_id uuid references auth.users, friendly_name text, factor_type text,
  status text, secret text, created_at timestamptz default now(), updated_at timestamptz default now());
create function auth.jwt() returns jsonb language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
alter default privileges for role sql_editor in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role sql_editor in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges for role sql_editor in schema public grant all on sequences to anon, authenticated, service_role;
grant all on all tables in schema auth to sql_editor;
grant execute on all functions in schema auth to public;
