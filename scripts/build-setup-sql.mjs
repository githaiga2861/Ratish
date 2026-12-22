// Joins every migration into supabase/setup.sql, for pasting into the Supabase SQL editor once.
// Run it again after adding a migration. CI fails if the file is out of date.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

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
if (process.argv.includes("--check")) {
  if (readFileSync(out, "utf8") !== sql) { console.error("supabase/setup.sql is out of date. Run: npm run setup-sql"); process.exit(1); }
} else writeFileSync(out, sql);
