import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { paddleEnv } from "./env";

type Config = NonNullable<ReturnType<typeof paddleEnv>>;
export type PaidPlan = "essentials" | "professional";
export type Period = "monthly" | "yearly";

const hmac = (secret: string, text: string) => createHmac("sha256", secret).update(text).digest("hex");
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Proves that a checkout reference came from us, so nobody can attach a payment to someone else's organization. */
export const checkoutReference = (c: Config, org: string) => hmac(c.PADDLE_WEBHOOK_SECRET, `caresync-checkout:${org}`);

export function priceId(c: Config, plan: PaidPlan, period: Period, trial = false): string {
  if (trial) return { essentials: { monthly: c.PADDLE_TRIAL_ESSENTIALS_MONTHLY, yearly: c.PADDLE_TRIAL_ESSENTIALS_YEARLY }, professional: { monthly: c.PADDLE_TRIAL_PROFESSIONAL_MONTHLY, yearly: c.PADDLE_TRIAL_PROFESSIONAL_YEARLY } }[plan][period];
  return { essentials: { monthly: c.PADDLE_PRICE_ESSENTIALS_MONTHLY, yearly: c.PADDLE_PRICE_ESSENTIALS_YEARLY }, professional: { monthly: c.PADDLE_PRICE_PROFESSIONAL_MONTHLY, yearly: c.PADDLE_PRICE_PROFESSIONAL_YEARLY } }[plan][period];
}
function planFor(c: Config, price: string | undefined): PaidPlan {
  for (const plan of ["essentials", "professional"] as const) for (const period of ["monthly", "yearly"] as const) for (const trial of [false, true]) if (price === priceId(c, plan, period, trial)) return plan;
  throw new Error("Paddle sent a price that isn't in the settings");
}

/** Checks the Paddle-Signature header against the untouched request body. */
export function validSignature(secret: string, header: string | null, body: string, now = Date.now()): boolean {
  const parts = (header ?? "").split(";").map((p) => p.split("=") as [string, string?]);
  const ts = parts.find(([k]) => k === "ts")?.[1];
  // Paddle suggests 5 seconds. A minute allows for clock differences; repeats are harmless because each event applies once.
  if (!ts || !/^\d+$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > 60) return false;
  const expected = hmac(secret, `${ts}:${body}`);
  return parts.some(([k, v]) => k === "h1" && !!v && same(v, expected));
}

const event = z.object({ event_id: z.string(), event_type: z.string(), occurred_at: z.string(), data: z.looseObject({ id: z.string() }) });
const custom = z.object({ organisation_id: z.uuid(), reference: z.string() });
const subscription = z.object({
  id: z.string(), status: z.enum(["active", "trialing", "past_due", "paused", "canceled"]), customer_id: z.string(), custom_data: z.unknown(),
  items: z.array(z.object({ quantity: z.number().int().positive(), price: z.object({ id: z.string() }) })).min(1),
  current_billing_period: z.object({ ends_at: z.string() }).nullish(),
  scheduled_change: z.object({ action: z.string(), effective_at: z.string() }).nullish(),
});
const transaction = z.object({
  id: z.string(), subscription_id: z.string().nullish(), origin: z.string().nullish(), currency_code: z.string(), invoice_number: z.string().nullish(), custom_data: z.unknown(),
  details: z.object({ totals: z.object({ grand_total: z.string() }) }),
});

/** Turns a Paddle notice into arguments for apply_billing_event, or null when it doesn't concern us. */
export function readEvent(c: Config, body: string): Record<string, unknown> | null {
  const e = event.parse(JSON.parse(body));
  const base = { p_event_id: e.event_id, p_event_type: e.event_type, p_occurred_at: e.occurred_at };
  const org = (data: unknown) => {
    const d = custom.safeParse(data);
    return d.success && same(d.data.reference, checkoutReference(c, d.data.organisation_id)) ? d.data.organisation_id : null;
  };
  if (e.event_type.startsWith("subscription.")) {
    const s = subscription.parse(e.data);
    const item = s.items[0]!;
    return { ...base, p_org: org(s.custom_data), p_subscription_id: s.id, p_subscription: {
      plan: planFor(c, item.price.id), status: s.status, facilities: item.quantity, customer_id: s.customer_id,
      period_end: s.current_billing_period?.ends_at ?? null, cancels_at: s.scheduled_change?.action === "cancel" ? s.scheduled_change.effective_at : null } };
  }
  if (e.event_type === "transaction.completed" || e.event_type === "transaction.payment_failed") {
    const t = transaction.parse(e.data);
    if (t.origin === "subscription_payment_method_change") return null;
    return { ...base, p_org: org(t.custom_data), p_subscription_id: t.subscription_id ?? null, p_payment: {
      id: t.id, status: e.event_type.slice("transaction.".length), amount: t.details.totals.grand_total, currency: t.currency_code, invoice_number: t.invoice_number ?? null } };
  }
  return null;
}

/** A short-lived link to Paddle's own page for changing plan or card, canceling, and downloading invoices. */
export async function portalLink(c: Config, customer: string, subscriptionId: string): Promise<string> {
  const base = c.PADDLE_API_URL ?? (c.PADDLE_ENV === "sandbox" ? "https://sandbox-api.paddle.com" : "https://api.paddle.com");
  const res = await fetch(`${base}/customers/${encodeURIComponent(customer)}/portal-sessions`, {
    method: "POST", headers: { authorization: `Bearer ${c.PADDLE_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ subscription_ids: [subscriptionId] }), signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Paddle portal request failed with ${res.status}`);
  return z.object({ data: z.object({ urls: z.object({ general: z.object({ overview: z.url({ protocol: /^https$/ }) }) }) }) }).parse(await res.json()).data.urls.general.overview;
}
