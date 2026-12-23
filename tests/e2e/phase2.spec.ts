import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { unzipSync, strFromU8 } from "fflate";
import { createHmac } from "node:crypto";
import pg from "pg";
import { TEST_ENV } from "../../playwright.config";
import { adminUrl } from "../support/database.mjs";
import { totp } from "../support/supabase-standin.mjs";

test.describe.configure({ mode: "serial" }); // one organization's story, from sign-up to a missed payment
const EMAIL = "robin@fir.example", PASSWORD = "long-enough-password";
let page: Page, org: string, secret: string;
const errors: string[] = [];

async function sql(text: string, params: unknown[] = []) {
  const url = new URL(adminUrl);
  url.pathname = "/caresync_local";
  const db = new pg.Client(url.href);
  await db.connect();
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
}
const mail = async (to: string) => ((await (await fetch("http://127.0.0.1:54329/__mail")).json()) as { to: string | string[]; subject: string; text: string }[]).filter((m) => [m.to].flat().includes(to));
const confirmUrl = async (email: string, next: string) => `/auth/confirm?next=${next}&token_hash=${(await sql("select confirmation_token t from auth.users where email=$1", [email]))[0].t}&type=email`;
const accessible = async (p: Page) => expect((await new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze()).violations.map((v) => `${v.id} ${v.nodes[0]?.html}`)).toEqual([]);
interface Opened { items: object[]; customData: { organisation_id: string; reference: string } }
const fakePaddle = () => page.route("https://cdn.paddle.com/**", (r) => r.fulfill({ contentType: "text/javascript", body: "window.Paddle={Environment:{set:e=>window.__env=e},Initialize:o=>window.__init=o,Checkout:{open:o=>window.__open=o}}" }));
const opened = async () => { await expect.poll(() => page.evaluate(() => (window as unknown as { __open?: object }).__open)).toBeTruthy(); return page.evaluate(() => (window as unknown as { __open: Opened }).__open); };
const paddle = (type: string, data: object, at = new Date()) => {
  const body = JSON.stringify({ event_id: `evt_${Math.random()}`, event_type: type, occurred_at: at.toISOString(), data });
  const ts = Math.floor(Date.now() / 1000);
  return page.request.post("/api/webhooks/paddle", { data: body, headers: { "content-type": "application/json", "paddle-signature": `ts=${ts};h1=${createHmac("sha256", TEST_ENV.PADDLE_WEBHOOK_SECRET).update(`${ts}:${body}`).digest("hex")}` } });
};
const csv = (name: string, text: string) => ({ name, mimeType: "text/csv", buffer: Buffer.from(text) });

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext()).newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
});
test.afterEach(() => expect(errors.splice(0), "browser console must be clean").toEqual([]));

test("a visitor signs up, confirms by email and turns on two-step verification", async () => {
  await page.route(/_next\/image\?url=https/, (r) => r.fulfill({ contentType: "image/svg+xml", body: "<svg xmlns='http://www.w3.org/2000/svg'/>" })); // photos need the internet
  await page.goto("/");
  await page.getByRole("banner").getByRole("link", { name: "Start free trial" }).click();
  await page.waitForURL("/start-trial");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Start free trial" }).click();
  await expect(page.getByText("Use at least 12 characters")).toBeVisible();
  await page.getByLabel("Your name").fill("Robin Fir");
  await page.getByLabel("Work email").fill(EMAIL);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel("Organization name").fill("Fir House");
  await page.getByLabel("Residents").fill("6");
  await main.getByRole("button", { name: "Start free trial" }).click();
  await page.waitForURL("/check-email");
  await expect(page.getByText(EMAIL)).toBeVisible();
  await page.getByRole("button", { name: "Send it again" }).click();
  await expect(page.getByText("a new email is on its way")).toBeVisible();

  const link = await confirmUrl(EMAIL, "/app");
  await page.goto(link);
  await page.getByRole("button", { name: "Confirm my email" }).click();
  await page.waitForURL(/\/mfa/);
  await page.getByRole("button", { name: "Set up authenticator" }).click();
  secret = (await page.getByTestId("totp-secret").textContent())!;
  await page.getByLabel("6-digit code").fill(totp(secret));
  await page.getByRole("button", { name: /continue/i }).click();
  await page.waitForURL(/\/app\/billing/); // a payment method comes before setup
  await fakePaddle();
  await expect(page.getByText("$0 due today")).toBeVisible();
  await accessible(page);
  const pay = page.getByRole("button", { name: "Add payment method" });
  await expect(pay).toBeDisabled(); // not before agreeing to the renewal terms
  await page.getByLabel(/I agree that my plan renews automatically/).check();
  await pay.click();
  const open = await opened();
  expect(open).toMatchObject({ items: [{ priceId: "tri_pm", quantity: 1 }] });
  const ends = new Date(Date.now() + 30 * 864e5).toISOString();
  expect((await (await paddle("subscription.created", { id: "sub_0", status: "trialing", customer_id: "ctm_0", custom_data: open.customData, items: [{ quantity: 1, price: { id: "tri_pm" } }], current_billing_period: { ends_at: ends } })).json()).outcome).toBe("applied");
  await page.goto("/app/billing?paid=1");
  await expect(page.getByText("Your 30-day free trial has started.")).toBeVisible();
  await expect(page.getByText("Trial ends and billing starts")).toBeVisible();
  await page.getByRole("link", { name: "Continue setting up" }).click();
  await page.waitForURL(/\/app\/onboarding/);
  await expect(page.getByRole("heading", { name: "Organization details" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  const [row] = await sql("select o.id, o.is_demo, s.status, s.trial_ends_at > now()+interval '29 days' ok from organisations o join subscriptions s on s.organisation_id=o.id where o.name='Fir House'");
  expect(row).toMatchObject({ status: "trialing", ok: true });
  org = row.id;
  await page.goto(link); // a used link explains itself
  await page.getByRole("button", { name: "Confirm my email" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/auth"));
});

test("the setup steps save, resume and complete the checklist", async () => {
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Getting started" })).toBeVisible();
  await expect(page.getByText("Practice mode.")).toBeVisible();
  await page.goto("/app/onboarding");
  await accessible(page);
  await page.getByLabel("Legal name").fill("Fir House LLC");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.waitForURL(/step=facility/);
  await page.getByLabel("Facility name").fill("Fir House");
  await page.getByLabel("Licensed beds").fill("6");
  await page.getByRole("button", { name: "Add facility" }).click();
  await page.waitForURL(/step=staff/);

  await page.getByLabel("Email").fill("ana@fir.example");
  await page.getByRole("button", { name: "Send invitation", exact: true }).click();
  await expect(page.getByText("Invitation sent to ana@fir.example.")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue("");
  await page.getByText("Invite several people from a spreadsheet").click();
  const bulk = page.locator("details").filter({ hasText: "Invite several" });
  await bulk.locator("input[type=file]").setInputFiles(csv("team.csv", "Email,Role,Facility\nsam@fir.example,Caregiver,Nowhere\n"));
  await bulk.getByRole("button", { name: "Send invitations" }).click();
  await expect(page.getByText("Row 2: there is no facility called Nowhere")).toBeVisible();
  await bulk.locator("input[type=file]").setInputFiles(csv("team.csv", "Email,Role,Facility\nsam@fir.example,Caregiver,Fir House\nkim@fir.example,Registered Nurse,\n"));
  await bulk.getByRole("button", { name: "Send invitations" }).click();
  await expect(page.getByText("2 invited.")).toBeVisible();
  await page.goto("/app/onboarding"); // leaving and returning lands on the next unfinished step
  await expect(page.getByRole("heading", { name: "Add residents" })).toBeVisible();

  await page.getByText("Import a spreadsheet").click();
  const imp = page.locator("details").filter({ hasText: "Import a spreadsheet" });
  await imp.locator("input[type=file]").setInputFiles(csv("r.csv", "First name,Last name,Date of birth,Room\nAda,Test,2/11/1941,1\nBo,Test,31/12/1940,2\n"));
  await imp.getByRole("button", { name: "Import residents" }).click();
  await expect(page.getByText(/Nothing was imported\. Row 3: Date of birth/)).toBeVisible();
  expect(await sql("select 1 from residents where organisation_id=$1", [org])).toHaveLength(0);
  await imp.locator("input[type=file]").setInputFiles(csv("r.csv", "First name,Last name,Date of birth,Room\nAda,Test,2/11/1941,1\n\"Bo, Jr\",Test,12/31/1940,2\n"));
  await imp.getByRole("button", { name: "Import residents" }).click();
  await expect(page.getByText("2 residents imported.")).toBeVisible();
  await page.getByRole("link", { name: "Continue" }).click();
  await page.waitForURL(/step=settings/);
  await accessible(page);
  await page.getByLabel("Medication times").fill("9:00, 21:00");
  await page.getByLabel("Progress notes to expect").selectOption("per_day");
  await page.getByRole("button", { name: "Save and finish" }).click();
  await page.waitForURL(/\/app$/);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Getting started" })).toHaveCount(0);
  await expect(page.getByText("33% of 6 licensed beds")).toBeVisible();
  expect((await sql("select med_pass_times::text t, note_expectation n from facility_settings f join organisations o on o.id=f.organisation_id where o.id=$1", [org]))[0]).toEqual({ t: "{09:00:00,21:00:00}", n: "per_day" });
});

test("an invited caregiver creates an account and joins, and only with that address", async ({ browser }) => {
  const invite = (await mail("ana@fir.example"))[0]!.text.match(/https?:\/\/\S+/)![0];
  const wrong = await browser.newPage();
  await wrong.goto(`/login?next=${encodeURIComponent(new URL(invite).pathname + new URL(invite).search)}`);
  await wrong.getByLabel("Work email").fill("caregiver@demo.caresync.test");
  await wrong.getByLabel("Password").fill("CareSync-Demo-2026");
  await wrong.getByRole("button", { name: "Sign in" }).click();
  await expect(wrong.getByText("You’re signed in as caregiver@demo.caresync.test")).toBeVisible();
  await wrong.close();

  const ana = await browser.newPage();
  await ana.goto(invite);
  await expect(ana.getByRole("heading", { name: "Join Fir House" })).toBeVisible();
  await ana.getByLabel("Your name").fill("Ana Reyes");
  await ana.getByLabel("Choose a password").fill(PASSWORD);
  await ana.getByRole("button", { name: "Create account" }).click();
  await ana.waitForURL("/check-email");
  await ana.goto(await confirmUrl("ana@fir.example", "/invite"));
  await ana.getByRole("button", { name: "Confirm my email" }).click();
  await ana.waitForURL("/invite");
  await expect(ana.getByLabel(/Your name/)).toHaveValue("Ana Reyes");
  await ana.getByRole("button", { name: "Join" }).click();
  await ana.waitForURL(/\/app$/);
  await expect(ana.getByText("My residents")).toBeVisible();
  await expect(ana.getByRole("link", { name: "Plan and billing" })).toHaveCount(0);
  await ana.goto("/app/billing");
  await expect(ana.getByText("Page not found")).toBeVisible();
  expect((await ana.request.get("/app/export")).status()).toBe(403);
  await ana.goto(invite);
  await expect(ana.getByText("This invitation can’t be used")).toBeVisible();
  await ana.close();
});

test("upgrading opens Paddle with the right order, and the verified notice activates the plan", async () => {
  await paddle("subscription.canceled", { id: "sub_0", status: "canceled", customer_id: "ctm_0", custom_data: null, items: [{ quantity: 1, price: { id: "tri_pm" } }] }); // coming back later: no second trial
  await fakePaddle();
  await page.goto("/app/billing");
  await accessible(page);
  await page.getByLabel(/Yearly/).check();
  await expect(page.getByText("$990 a year, before tax")).toBeVisible();
  await expect(page.getByText("Billing starts today")).toBeVisible();
  await page.getByRole("button", { name: "Continue to payment" }).click();
  const open = await opened();
  expect(open).toMatchObject({ items: [{ priceId: "pri_py", quantity: 1 }], customData: { organisation_id: org }, customer: { email: EMAIL } });

  const sub = { id: "sub_1", status: "active", customer_id: "ctm_1", custom_data: open.customData, items: [{ quantity: 1, price: { id: "pri_py" } }], current_billing_period: { ends_at: "2027-12-22T00:00:00Z" } };
  await page.goto("/app/billing?paid=1");
  await expect(page.getByText("Waiting for confirmation")).toBeVisible();
  const forged = await page.request.post("/api/webhooks/paddle", { data: "{}", headers: { "paddle-signature": "ts=1;h1=00" } });
  expect(forged.status()).toBe(401);
  expect((await (await paddle("subscription.created", sub)).json()).outcome).toBe("applied");
  await paddle("transaction.completed", { id: "txn_1", origin: "web", subscription_id: "sub_1", currency_code: "USD", invoice_number: "100-1", custom_data: open.customData, details: { totals: { grand_total: "99000" } } });
  await expect(page.getByText("Your plan is active.")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("row", { name: /\$990\.00 100-1 Paid/ })).toBeVisible();
  await page.route("https://customer-portal.paddle.com/**", (r) => r.fulfill({ body: "portal" }));
  await page.getByRole("button", { name: "Manage plan" }).click();
  await page.waitForURL("https://customer-portal.paddle.com/sub_1");

  await page.goto("/app/facilities");
  await page.getByRole("button", { name: "Add facility" }).click();
  await page.getByRole("dialog").getByLabel("Facility name").fill("Second");
  await page.getByRole("dialog").getByLabel("Licensed beds").fill("6");
  await page.getByRole("dialog").getByRole("button", { name: "Add facility" }).click();
  await expect(page.getByText("Your plan covers 1 facility. Change your plan to add another.")).toBeVisible();
});

test("a failed payment warns, then makes the workspace read-only, and records can always be downloaded", async () => {
  const sub = { id: "sub_1", status: "past_due", customer_id: "ctm_1", custom_data: null, items: [{ quantity: 1, price: { id: "pri_py" } }], current_billing_period: { ends_at: "2027-12-22T00:00:00Z" } };
  await paddle("subscription.past_due", sub);
  await page.goto("/app/residents");
  await expect(page.getByText("The last payment didn’t go through.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add resident" })).toBeVisible();
  await sql("update subscriptions set past_due_since=now()-interval '8 days' where organisation_id=$1", [org]);
  await page.reload();
  await expect(page.getByText("read-only because a payment is overdue")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add resident" })).toHaveCount(0);
  await expect(page.getByRole("cell", { name: "Test, Ada" })).toBeVisible();

  const res = await page.request.get("/app/export");
  expect(res.status()).toBe(200);
  const files = unzipSync(new Uint8Array(await res.body()));
  expect(strFromU8(files["residents.csv"]!)).toContain("Bo, Jr");
  expect(strFromU8(files["residents.csv"]!)).not.toContain("Demo-");
  expect(strFromU8(files["audit_log.csv"]!)).toContain("full_export");

  await paddle("subscription.updated", { ...sub, status: "active" });
  await page.reload();
  await expect(page.getByText("read-only")).toHaveCount(0);
});

test("trial reminder emails go to administrators, once", async () => {
  await sql("update subscriptions set status='trialing', paddle_subscription_id=null, trial_ends_at=now()+interval '6 days 23 hours' where organisation_id=$1", [org]);
  const run = (key: string) => page.request.get("/api/cron/trial-reminders", { headers: { authorization: `Bearer ${key}` } });
  expect((await run("wrong")).status()).toBe(401);
  expect(await (await run("test-cron")).json()).toEqual({ due: 1, sent: 1 });
  expect(await (await run("test-cron")).json()).toEqual({ due: 0, sent: 0 });
  expect((await mail(EMAIL)).map((m) => m.subject)).toEqual(["Your CareSync trial ends in 7 days"]);
  await page.goto("/app");
  await expect(page.getByText("Your free trial ends in 7 days.")).toBeVisible();
  await page.goto("/app/settings");
  await accessible(page);
  await page.setViewportSize({ width: 360, height: 780 });
  for (const p of ["/app", "/app/onboarding?step=staff", "/app/onboarding?step=settings", "/app/settings", "/app/billing", "/app/staff", "/app/residents"]) {
    await page.goto(p);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), p).toBe(true);
  }
});
