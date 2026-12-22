// Runs CareSync on this machine with demo data, using plain Postgres and the test stand-in for Supabase.
// Prefer `supabase start` when Docker is available. See README.md.
import { spawn } from "node:child_process";
import { createDatabase } from "../tests/support/database.mjs";
import { SERVICE_KEY, startStandin } from "../tests/support/supabase-standin.mjs";

const url = await createDatabase("caresync_local");
await startStandin(url, 54329);
const mode = process.argv[2] === "start" ? "start" : "dev";
const port = process.env.PORT ?? "3000";
console.log(`Demo sign-in: admin@demo.caresync.test / CareSync-Demo-2026`);
const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", mode, "-p", port], {
  stdio: "inherit",
  env: { ...process.env, SUPABASE_URL: "http://127.0.0.1:54329", SUPABASE_PUBLISHABLE_KEY: "local", SUPABASE_SECRET_KEY: SERVICE_KEY, APP_URL: `http://localhost:${port}` },
});
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => next.kill(s));
next.on("exit", (code) => process.exit(code ?? 0));
