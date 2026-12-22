import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { cookieOptions } from "./cookies";
import { env } from "@/lib/env";

/** Supabase client for the signed-in person. Row-level security applies to everything it does. */
export async function supabase() {
  const [jar, head] = await Promise.all([cookies(), headers()]);
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } = env();
  return createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookieOptions,
    global: {
      headers: {
        "x-caresync-client-ip": head.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "",
        "x-caresync-user-agent": (head.get("user-agent") ?? "").slice(0, 400),
      },
    },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) jar.set(name, value, options);
        } catch {
          // Pages cannot set cookies while rendering. src/proxy.ts has already refreshed the session.
        }
      },
    },
  });
}
