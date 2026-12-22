import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { cookieOptions } from "@/lib/supabase/cookies";

/** Refreshes the session and sets a per-request Content Security Policy. Access is decided in the database, not here. */
export async function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV === "development";
  // Only the billing page may load Paddle, and only once payments are set up.
  const pay = request.nextUrl.pathname === "/app/billing" && process.env.PADDLE_CLIENT_TOKEN ? " https://*.paddle.com" : "";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'unsafe-inline'${pay}`,
    `img-src 'self' data:${pay}`,
    `font-src 'self'${pay}`,
    `connect-src 'self'${pay}${dev ? " ws:" : ""}`, `frame-src 'self'${pay}`, "worker-src 'self'", "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  const respond = () => {
    const headers = new Headers(request.headers);
    headers.set("x-nonce", nonce);
    headers.set("content-security-policy", csp);
    return NextResponse.next({ request: { headers } });
  };
  let response = respond();

  const client = createServerClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    cookieOptions,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = respond();
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
      },
    },
  });
  await client.auth.getSession(); // refreshes the token when it is close to expiry

  response.headers.set("content-security-policy", csp);
  return response;
}

export const config = { matcher: ["/((?!_next/static|_next/image|icon.svg|brand/|sw.js|offline.html|manifest.webmanifest).*)"] };
