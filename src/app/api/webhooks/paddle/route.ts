import { paddleEnv } from "@/lib/env";
import { readEvent, validSignature } from "@/lib/paddle";
import { serviceRpc } from "@/lib/supabase/service";

/** Paddle's notices about subscriptions and payments. Any error answer makes Paddle send the notice again. */
export async function POST(request: Request) {
  const config = paddleEnv();
  if (!config) return new Response("Payments are not set up", { status: 503 });
  const body = await request.text();
  if (!validSignature(config.PADDLE_WEBHOOK_SECRET, request.headers.get("paddle-signature"), body)) return new Response("Invalid signature", { status: 401 });
  try {
    const args = readEvent(config, body);
    return Response.json({ outcome: args ? await serviceRpc<string>("apply_billing_event", args) : "not needed" });
  } catch (e) {
    console.error("Paddle notice failed", e instanceof Error ? e.message : "unknown");
    return new Response("Could not process", { status: 500 });
  }
}
