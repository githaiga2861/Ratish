-- DEMO DATA for local and demo projects only. `supabase db reset` runs this; never run it in production.
-- Every person here is invented. Password for all demo accounts: CareSync-Demo-2026
do $$
declare
  u record; v_admin uuid; v_org uuid; v_org2 uuid; f1 uuid; f2 uuid; fb uuid; m_care uuid; r1 uuid;
  ids jsonb := '{}'; v_id uuid;
begin
  for u in select * from (values
    ('admin@demo.caresync.test','Dana Whitlock'), ('manager@demo.caresync.test','Marcus Hale'),
    ('nurse@demo.caresync.test','Priya Raman, RN'), ('caregiver@demo.caresync.test','Lena Ortiz'),
    ('billing@demo.caresync.test','Tom Becker'), ('other@demo.caresync.test','Ingrid Foss'),
    ('platform@demo.caresync.test','Platform Admin')) v(email, name)
  loop
    v_id := gen_random_uuid(); ids := ids || jsonb_build_object(split_part(u.email,'@',1), v_id);
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data,
        raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
      values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated','authenticated', u.email,
        extensions.crypt('CareSync-Demo-2026', extensions.gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}',
        jsonb_build_object('name',u.name), now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), v_id, v_id::text, jsonb_build_object('sub',v_id,'email',u.email), 'email', now(), now(), now());
  end loop;
  insert into app.platform_admins (user_id) values ((ids->>'platform')::uuid);

  insert into public.organisations (name, org_type, state, is_demo) values ('Demo: Cedar Grove Care','adult_family_home','WA',true) returning id into v_org;
  insert into public.organisations (name, org_type, state, is_demo) values ('Demo: Birchwood Homes','adult_family_home','WA',true) returning id into v_org2;
  insert into public.subscriptions (organisation_id, trial_ends_at, max_facilities) values
    (v_org, now() + interval '30 days', 3), (v_org2, now() + interval '30 days', 1);
  insert into public.facilities (organisation_id, name, licence_number, capacity, city, state) values (v_org,'Cedar Grove House','DEMO-0001',6,'Tacoma','WA') returning id into f1;
  insert into public.facilities (organisation_id, name, licence_number, capacity, city, state) values (v_org,'Alder Court','DEMO-0002',6,'Lakewood','WA') returning id into f2;
  insert into public.facilities (organisation_id, name, licence_number, capacity, city, state) values (v_org2,'Birchwood One','DEMO-0101',6,'Olympia','WA') returning id into fb;

  insert into public.memberships (organisation_id, user_id, role_id, display_name, email, all_facilities, facility_ids)
  select v.org, (ids->>v.u)::uuid, r.id, au.raw_user_meta_data->>'name', au.email, v.all_f, v.fac
  from (values
    (v_org,'admin','org_admin',true,'{}'::uuid[]), (v_org,'manager','facility_manager',false,array[f1]),
    (v_org,'nurse','registered_nurse',true,'{}'), (v_org2,'nurse','registered_nurse',true,'{}'),
    (v_org,'caregiver','caregiver',false,array[f1]), (v_org,'billing','billing_admin',true,'{}'),
    (v_org2,'other','org_admin',true,'{}')) v(org,u,role_key,all_f,fac)
  join public.roles r on r.key = v.role_key and r.organisation_id is null
  join auth.users au on au.id = (ids->>v.u)::uuid;

  insert into public.residents (organisation_id, facility_id, first_name, last_name, date_of_birth, room, status, admitted_on) values
    (v_org,f1,'Walter','Demo-Finch','1941-03-08','1','active','2026-02-11') returning id into r1;
  insert into public.residents (organisation_id, facility_id, first_name, last_name, date_of_birth, room, status, admitted_on) values
    (v_org,f1,'Rosa','Demo-Lind','1938-09-21','2','active','2025-11-03'),
    (v_org,f1,'Harold','Demo-Nyberg','1945-06-30','3','hospital','2026-05-19'),
    (v_org,f2,'June','Demo-Abbott','1936-12-02','1','active','2026-01-27'),
    (v_org2,fb,'Edith','Demo-Vance','1940-04-14','1','active','2026-03-05');
  update public.residents set code_status='dnr', polst_on_file=true, diet='Low salt', care_instructions='Uses a walker. Stand on his left side.', preferred_name='Walt' where id = r1;
  insert into public.allergies (organisation_id, resident_id, substance, kind, severity, reaction) values (v_org,r1,'Penicillin','drug','severe','Trouble breathing');
  insert into public.diagnoses (organisation_id, resident_id, description, icd10) values (v_org,r1,'High blood pressure','I10');
  insert into public.resident_contacts (organisation_id, resident_id, name, relationship, phone, is_emergency, authority) values (v_org,r1,'Claire Demo-Finch','Daughter','253-555-0142',true,'health_poa');
  insert into public.resident_providers (organisation_id, resident_id, kind, name, practice, phone) values (v_org,r1,'primary_care','Dr. Demo Osei','Demo Family Clinic','253-555-0177');
  insert into public.progress_notes (organisation_id, facility_id, resident_id, occurred_at, body, author_name)
    values (v_org, f1, r1, now() - interval '2 days', 'Ate a full breakfast and walked to the garden with his walker.', 'Lena Ortiz, Caregiver');

  select id into m_care from public.memberships where organisation_id = v_org and user_id = (ids->>'caregiver')::uuid;
  insert into public.resident_assignments (organisation_id, resident_id, membership_id) values (v_org, r1, m_care);
end $$;
