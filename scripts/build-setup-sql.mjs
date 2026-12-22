// Joins every migration into supabase/setup.sql, for a new project, and writes one file per later migration
// into supabase/updates, for a project that is already set up. Both are for pasting into the SQL editor.
// Run it again after adding a migration. CI fails if the file is out of date.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

const dir = new URL("../supabase/migrations/", import.meta.url), out = new URL("../supabase/setup.sql", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const versions = files.map((f) => `  ('${f.split("_")[0]}', '${f.replace(/^\d+_|\.sql$/g, "")}')`).join(",\n");
const sql = `-- CareSync database setup, for a NEW Supabase project.
-- Paste this whole file into the SQL editor and press Run, once. Either all of it is applied or none of it.
-- It contains no demo data. Made by scripts/build-setup-sql.mjs, so don't edit it by hand.

begin;

do $$ begin
  if to_regclass('public.organisations') is not null then
    raise exception 'CareSync is already set up in this project. Nothing was changed.';
  end if;
end $$;

${files.map((f) => `-- ===== ${f} =====\n${readFileSync(new URL(f, dir), "utf8").trim()}\n`).join("\n")}
-- Tell the Supabase CLI that these steps are done, so that later updates start from here.
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
insert into supabase_migrations.schema_migrations (version, name) values
${versions}
on conflict (version) do nothing;

commit;

select 'CareSync is set up' as result, count(*) as tables from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE';
`;
const FIRST_RELEASE = "20261222000600";
const results = new Map([[out, sql]]);
let previous = FIRST_RELEASE;
for (const f of files) {
  const version = f.split("_")[0], name = f.replace(/^\d+_|\.sql$/g, "");
  if (version <= FIRST_RELEASE) continue;
  results.set(new URL(`../supabase/updates/${version}_${name}.sql`, import.meta.url), `-- CareSync update: ${name}. For a project that is already set up.
-- Paste this whole file into the SQL editor and press Run, once. Either all of it is applied or none of it.
-- Made by scripts/build-setup-sql.mjs, so don't edit it by hand.

begin;

do $$ begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${version}') then
    raise exception 'This update is already in place. Nothing was changed.';
  elsif not exists (select 1 from supabase_migrations.schema_migrations where version = '${previous}') then
    raise exception 'An earlier CareSync update is missing. Run that one first. Nothing was changed.';
  end if;
end $$;

${readFileSync(new URL(f, dir), "utf8").trim()}

insert into supabase_migrations.schema_migrations (version, name) values ('${version}', '${name}');

commit;

select 'CareSync update is in place: ${name}' as result;
`);
  previous = version;
}
mkdirSync(new URL("../supabase/updates/", import.meta.url), { recursive: true });
for (const [file, text] of results) {
  if (!process.argv.includes("--check")) writeFileSync(file, text);
  else if (!existsSync(file) || readFileSync(file, "utf8") !== text) { console.error(`${file.pathname} is out of date. Run: npm run setup-sql`); process.exit(1); }
}
