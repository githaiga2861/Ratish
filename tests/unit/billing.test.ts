import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { csvRecords, parseCsv, readDate, toCsv } from "@/lib/csv";
import { hoursSchema, inviteSchema, residentSchema } from "@/lib/schemas";

vi.mock("server-only", () => ({}));
let P: typeof import("@/lib/paddle"), c: NonNullable<ReturnType<typeof import("@/lib/env").paddleEnv>>;
const secret = "whsec";
beforeAll(async () => {
  for (const [k, v] of Object.entries({ PADDLE_ENV: "sandbox", PADDLE_CLIENT_TOKEN: "test_x", PADDLE_API_KEY: "k", PADDLE_WEBHOOK_SECRET: secret, PADDLE_PRICE_ESSENTIALS_MONTHLY: "pri_em", PADDLE_PRICE_ESSENTIALS_YEARLY: "pri_ey", PADDLE_PRICE_PROFESSIONAL_MONTHLY: "pri_pm", PADDLE_PRICE_PROFESSIONAL_YEARLY: "pri_py", PADDLE_TRIAL_ESSENTIALS_MONTHLY: "tri_em", PADDLE_TRIAL_ESSENTIALS_YEARLY: "tri_ey", PADDLE_TRIAL_PROFESSIONAL_MONTHLY: "tri_pm", PADDLE_TRIAL_PROFESSIONAL_YEARLY: "tri_py" })) vi.stubEnv(k, v);
  P = await import("@/lib/paddle");
  c = (await import("@/lib/env")).paddleEnv()!;
});
const ORG = "3f2b8c1e-5d4a-4b6f-9e21-7a8c9d0e1f2a";

describe("Paddle signature", () => {
  const body = '{"a":1}', now = 1_700_000_000_000, ts = now / 1000;
  const h1 = createHmac("sha256", secret).update(`${ts}:${body}`).digest("hex");
  it("accepts the real one, also while secrets rotate", () => {
    expect(P.validSignature(secret, `ts=${ts};h1=${h1}`, body, now)).toBe(true);
    expect(P.validSignature(secret, `ts=${ts};h1=${"0".repeat(64)};h1=${h1}`, body, now)).toBe(true);
  });
  it("rejects changes, old messages and nonsense", () => {
    expect(P.validSignature(secret, `ts=${ts};h1=${h1}`, body + " ", now)).toBe(false);
    expect(P.validSignature(secret, `ts=${ts};h1=${h1}`, body, now + 61_000)).toBe(false);
    for (const h of [null, "", "ts=;h1=", `h1=${h1}`, `ts=${ts}`, `ts=abc;h1=${h1}`, `ts=${ts};h1=é`]) expect(P.validSignature(secret, h, body, now)).toBe(false);
  });
});
describe("Paddle events", () => {
  const sub = (custom_data: unknown, price = "pri_py") => JSON.stringify({ event_id: "evt_1", event_type: "subscription.updated", occurred_at: "2027-01-01T00:00:00Z", data: { id: "sub_1", status: "active", customer_id: "ctm_1", custom_data, items: [{ quantity: 3, price: { id: price } }], current_billing_period: { ends_at: "2028-01-01T00:00:00Z" }, scheduled_change: { action: "cancel", effective_at: "2028-01-01T00:00:00Z" } } });
  it("reads the plan, size and organization", () => {
    expect(P.readEvent(c, sub({ organisation_id: ORG, reference: P.checkoutReference(c, ORG) }))).toMatchObject({ p_org: ORG, p_subscription: { plan: "professional", facilities: 3, cancels_at: "2028-01-01T00:00:00Z" } });
  });
  it("ignores an organization we didn't sign for, and refuses unknown prices", () => {
    expect(P.readEvent(c, sub({ organisation_id: ORG, reference: "forged" }))).toMatchObject({ p_org: null });
    expect(() => P.readEvent(c, sub(null, "pri_other"))).toThrow(/price/);
  });
  it("reads payments and skips card changes", () => {
    const t = (origin: string) => JSON.stringify({ event_id: "evt_2", event_type: "transaction.completed", occurred_at: "2027-01-01T00:00:00Z", data: { id: "txn_1", origin, subscription_id: "sub_1", currency_code: "USD", invoice_number: "9-1", custom_data: null, details: { totals: { grand_total: "9900" } } } });
    expect(P.readEvent(c, t("web"))).toMatchObject({ p_payment: { status: "completed", amount: "9900" } });
    expect(P.readEvent(c, t("subscription_payment_method_change"))).toBeNull();
  });
});
describe("spreadsheets", () => {
  it("reads quotes, commas, line breaks and Excel's hidden first character", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, ""y""","line\n2"\r\n\r\n')).toEqual([["a", "b"], ['x, "y"', "line\n2"]]);
    expect(() => parseCsv('a\n"open')).toThrow(/quotation/);
    expect(csvRecords("First Name,LAST name\n Ada ,B", ["first_name", "last_name"], 5)).toEqual([{ first_name: "Ada", last_name: "B" }]);
    expect(() => csvRecords("name\nx", ["first_name"], 5)).toThrow(/first name/);
  });
  it("reads real dates only", () => {
    expect([readDate("2/11/1941"), readDate("1941-02-11"), readDate("2/30/1941"), readDate("13/1/1941"), readDate("soon")]).toEqual(["1941-02-11", "1941-02-11", null, null, null]);
    expect(residentSchema.safeParse({ first_name: "A", last_name: "B", preferred_name: "", room: "", date_of_birth: "2999-01-01", admitted_on: "" }).success).toBe(false);
  });
  it("writes files that can't run as formulas", () => {
    expect(toCsv([{ a: "=1+1", b: -5, c: null, d: { x: 1 } }])).toBe('a,b,c,d\r\n\'=1+1,-5,,"{""x"":1}"\r\n');
  });
});
it("shift hours and invitations are checked", () => {
  const h = { day_start: "07:00", evening_start: "", night_start: "19:00", med_pass_times: "20:00, 8:00, 8:00" };
  expect(hoursSchema.parse(h)).toEqual({ day_start: "07:00", evening_start: null, night_start: "19:00", med_pass_times: ["08:00", "20:00"] });
  expect(hoursSchema.safeParse({ ...h, evening_start: "20:00" }).success).toBe(false);
  expect(hoursSchema.safeParse({ ...h, med_pass_times: "25:00" }).success).toBe(false);
  expect(inviteSchema.safeParse({ email: "a@b.co", role: "licensor", access_until: "" }).success).toBe(false);
  expect(inviteSchema.safeParse({ email: "a@b.co", role: "family_member", access_until: "" }).success).toBe(false);
});
