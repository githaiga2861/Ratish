// TEST ONLY. Builds a throwaway database from the real migrations.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import pg from "pg";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const adminUrl = process.env.TEST_POSTGRES_URL ?? "postgres://postgres:postgres@127.0.0.1:5432/postgres";

export async function createDatabase(name) {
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
  await db.query(readFileSync(path.join(root, "supabase/setup.sql"), "utf8"));
  await db.query("reset session authorization");
  await db.query(readFileSync(path.join(root, "supabase/seed.sql"), "utf8"));
  await db.end();
  return url.href;
}
