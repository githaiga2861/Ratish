import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

type ServiceFunction = "apply_billing_event" | "claim_trial_reminders" | "release_trial_reminder";

/**
 * Runs one of three system functions with the secret key, which bypasses row-level security.
 * Only the Paddle webhook and the reminder job may use this, after checking who is calling.
 */
export async function serviceRpc<T>(name: ServiceFunction, args: Record<string, unknown> = {}): Promise<T> {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new Error("SUPABASE_SECRET_KEY is not set. See .env.example.");
  const client = createClient(env().SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(`${name} failed: ${error.message}`);
  return data as T;
}
