// TEST ONLY. Builds a throwaway database from the real migrations.
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import pg from "pg";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const adminUrl = process.env.TEST_POSTGRES_URL ?? "postgres://postgres:postgres@127.0.0.1:5432/postgres";

/** With `upgrade`, starts from the first release and applies the update files, as an existing customer would. */
export async function createDatabase(name, { upgrade = false } = {}) {
  if (!/^caresync_[a-z0-9_]+$/.test(name)) throw new Error("Refusing to recreate a database not named caresync_*");
  const admin = new pg.Client(adminUrl);
  await admin.connect();
  await admin.query(`drop database if exists ${name} with (force)`);
  await admin.query(`create database ${name}`);
  await admin.end();
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const db = new pg.Client(url.href);
  await db.connect();
  await db.query(readFileSync(path.join(root, "tests/support/supabase-shim.sql"), "utf8"));
  // On Supabase the SQL editor's role is not a superuser. Install with the same limits, so nothing works only here.
  await db.query("set session authorization sql_editor");
  const read = (...p) => readFileSync(path.join(root, "supabase", ...p), "utf8");
  if (upgrade) {
    const first = readdirSync(path.join(root, "supabase/migrations")).sort().filter((f) => f < "20261222000601");
    await db.query("create schema supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text)");
    for (const f of first) {
      await db.query(read("migrations", f));
      await db.query("insert into supabase_migrations.schema_migrations (version, name) values ($1, $1)", [f.split("_")[0]]);
    }
    for (const f of readdirSync(path.join(root, "supabase/updates")).sort()) await db.query(read("updates", f));
  } else await db.query(read("setup.sql"));
  await db.query("reset session authorization");
  await db.query(read("seed.sql"));
  await db.end();
  return url.href;
}
