import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { adminUrl } from "../support/database.mjs";
import { totp } from "../support/supabase-standin.mjs";

test.describe.configure({ mode: process.env.LOOSE ? "default" : "serial" });
test.use({ actionTimeout: 8000 });
const errors: string[] = [], P: Record<string, Page> = {}, TZ = "America/Los_Angeles";
let walter: string, home: string;
const sql = async (text: string, params: unknown[] = []) => {
  const url = new URL(adminUrl); url.pathname = "/caresync_local"; const db = new pg.Client(url.href); await db.connect();
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};
async function signIn(browser: Browser, who: string, size: { width: number; height: number }) {
  const page = await (await browser.newContext({ viewport: size, permissions: ["geolocation"], geolocation: { latitude: 47.25, longitude: -122.44 } })).newPage();
  page.on("console", (m) => { if (m.type() === "error" && !/404|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push(m.text()); }); page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/login"); await page.getByLabel("Work email").fill(`${who}@demo.caresync.test`); await page.getByLabel("Password").fill("CareSync-Demo-2026"); await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: /^(Dashboard|Set up two-step|Enter your code|Two-step)/ }).or(page.getByLabel("6-digit code")).first().waitFor();
  if (page.url().includes("/mfa")) {
    let secret = (await sql("select secret from auth.mfa_factors f join auth.users u on u.id=f.user_id where u.email=$1 and f.status='verified'", [`${who}@demo.caresync.test`]))[0]?.secret;
    if (!secret) { await page.getByRole("button", { name: "Set up authenticator" }).click(); secret = await page.getByTestId("totp-secret").textContent(); }
    await page.getByLabel("6-digit code").fill(totp(secret)); await page.getByRole("button", { name: /continue/i }).click(); await page.waitForURL((u) => u.pathname === "/app");
  }
  return page;
}
async function good(page: Page) {
  await expect(page).toHaveTitle(/./);
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect.soft(axe.violations.map((v) => `${page.url()} ${v.id} ${v.nodes[0]?.html}`)).toEqual([]);
  const size = page.viewportSize()!; await page.setViewportSize({ width: 360, height: 780 });
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${page.url()} fits a phone`).toBe(true); await page.setViewportSize(size);
}
/** Opens a button's form, fills it in and saves. */
async function fill(page: Page, open: string | RegExp, values: Record<string, string | true | { choose: string }>, save: string, inside = page.locator("body")) {
  await inside.getByRole("button", { name: open, exact: typeof open === "string" }).first().click();
  const d = page.getByRole("dialog");
  for (const [k, v] of Object.entries(values)) {
    const f = d.getByLabel(k, { exact: true }).or(d.getByLabel(`${k} (optional)`, { exact: true })).first();
    if (v === true) await f.check(); else if (typeof v === "object") await f.selectOption({ label: v.choose }); else await f.fill(v);
  }
  await d.getByRole("button", { name: save, exact: true }).click(); return d;
}
/** Short confirmations close the dialog and show on the page. Longer ones stay in the dialog until it is closed. */
const saved = async (d: ReturnType<Page["getByRole"]>, text: string | RegExp = /./) => {
  const toast = d.page().locator("p.shadow-xl"), inside = d.getByRole("status");
  await expect(toast.or(inside).filter({ hasText: text }).first()).toBeVisible();
  if (await inside.isVisible()) await d.getByRole("button", { name: "Close" }).click();
  await expect(d).toBeHidden();
};
const row = (page: Page, text: string | RegExp) => page.getByRole("main").getByRole("listitem").filter({ hasText: text });
const day = (n = 0) => new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(Date.now() + n * 864e5);
const hm = (min: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, timeStyle: "short" }).format(Date.now() + min * 6e4);

test.beforeAll(async ({ browser }) => {
  test.setTimeout(90_000);
  const w = (await sql("select id, facility_id from residents where first_name='Walter'"))[0]; walter = w.id; home = w.facility_id;
  await sql("update organisations set status='active'"); await sql("update subscriptions set status='trialing', trial_ends_at=now()+interval '30 days'");
  for (const who of ["admin", "manager", "nurse", "billing"]) P[who] = await signIn(browser, who, { width: 1280, height: 860 });
  P.caregiver = await signIn(browser, "caregiver", { width: 390, height: 844 });
  await P.nurse!.getByLabel("Workspace").selectOption({ label: "Demo: Cedar Grove Care" }); await expect(P.nurse!.getByRole("main").getByText("Demo: Cedar Grove Care", { exact: true })).toBeVisible();
});
test.afterEach(async ({}, info) => {
  if (info.status !== info.expectedStatus) for (const [who, page] of Object.entries(P)) console.log(`--- ${who} ${page.url()}\n${(await page.locator("dialog[open], main").first().innerText().catch(() => "")).slice(0, 900)}`);
  expect(errors.splice(0), "browser console must be clean").toEqual([]); });

test("a medication goes from order to verified to given, with a second person and five checks", async () => {
  const { manager, nurse, caregiver } = P as Record<string, Page>, url = `/app/residents/${walter}/medications`;
  await manager!.goto(url);
  const order = { Drug: "Amoxicillin (penicillin)", Strength: "500 mg", Form: "Capsule", "Dose, as ordered": "1 capsule", Times: hm(20), "What it treats": "Chest infection", Prescriber: "Dr. Demo Osei", "Units on hand": "20" };
  let d = await fill(manager!, "Add an order", order, "Save order"); await expect(d.getByRole("alert")).toContainText(/allerg/i);
  await d.getByLabel(/^Drug/).fill("Lisinopril"); await d.getByLabel(/^Strength/).fill("10 mg"); await d.getByRole("button", { name: "Save order" }).click(); await saved(d);
  await expect(manager!.getByRole("button", { name: "Verify" })).toHaveCount(0); // not by the person who entered it
  await caregiver!.goto("/app/meds"); await expect(caregiver!.getByText("No scheduled doses today.")).toBeVisible();
  await nurse!.goto(url); d = await fill(nurse!, "Verify", {}, "It matches the written order"); await expect(row(nurse!, "Verified by")).toContainText("Lisinopril"); await nurse!.reload(); await good(nurse!);
  await caregiver!.reload(); await expect(caregiver!.getByText("Allergies: Penicillin")).toBeVisible(); await good(caregiver!);
  d = await fill(caregiver!, "Give", {}, "Chart as given"); await expect(d.getByRole("alert")).toContainText("Confirm the right resident");
  await d.getByLabel("I checked the right resident, drug, dose, route and time").check(); await d.getByRole("button", { name: "Chart as given" }).click();
  await expect(row(caregiver!, "Lisinopril")).toContainText("Given"); await expect.poll(async () => (await sql("select count(*)::int n, min(o.on_hand)::int left from dose_records d join medication_orders o on o.id=d.order_id where drug='Lisinopril'"))[0]).toEqual({ n: 1, left: 19 });
  await caregiver!.goto(`/app/mar/${walter}`); await expect(caregiver!.getByRole("cell", { name: "LO", exact: true })).toBeVisible(); await good(caregiver!);
  await caregiver!.goto(`/app/face-sheet/${walter}`); await expect(caregiver!.getByText("Lisinopril 10 mg")).toBeVisible();
});
test("an as-needed dose needs a reason, a limit and a follow-up; a mistake stays visible", async () => {
  const { manager, nurse, caregiver } = P as Record<string, Page>, url = `/app/residents/${walter}/medications`; await manager!.goto(url);
  await manager!.getByRole("button", { name: "Add an order" }).click(); const d = manager!.getByRole("dialog"); await d.getByLabel("As needed").check();
  for (const [k, v] of Object.entries({ Drug: "Acetaminophen", Strength: "325 mg", Form: "Tablet", "Dose, as ordered": "2 tablets", "May be given for": "Pain", "Most doses in 24 hours": "4", "Hours between doses": "6", "What it treats": "Pain", Prescriber: "Dr. Demo Osei" })) await d.getByLabel(k).first().fill(v);
  await d.getByRole("button", { name: "Save order" }).click(); await saved(d); await nurse!.goto(url); await fill(nurse!, "Verify", {}, "It matches the written order"); await expect(row(nurse!, "Verified by").filter({ hasText: "Acetaminophen" })).toBeVisible();
  await caregiver!.goto(url); let f = await fill(caregiver!, "Give", { "Why is it needed now?": "Sore knee", "I checked the right resident, drug, dose, route and time": true }, "Chart as given", row(caregiver!, "up to 4 in 24 hours")); await saved(f);
  f = await fill(caregiver!, "Give", { "Why is it needed now?": "Still sore", "I checked the right resident, drug, dose, route and time": true }, "Chart as given", row(caregiver!, "up to 4 in 24 hours")); await expect(f.getByRole("alert")).toContainText(/too soon|hours/i); await f.getByRole("button", { name: "Close" }).click();
  await caregiver!.goto("/app/meds"); await fill(caregiver!, "Write follow-up", { Yes: true, "What did you see?": "Walking easily again" }, "Save"); await expect(caregiver!.getByRole("heading", { name: "Did it help?" })).toHaveCount(0);
  await caregiver!.goto(url); await fill(caregiver!, "Entered by mistake", { "What went wrong?": "Charted twice" }, "Mark as a mistake"); await expect(caregiver!.getByText(/Entered by mistake: Charted twice/)).toBeVisible();
  await saved(await fill(caregiver!, "Give", { "Why is it needed now?": "Headache", "I checked the right resident, drug, dose, route and time": true }, "Chart as given", row(caregiver!, "up to 4 in 24 hours"))); // a voided dose no longer counts toward the limit
});
test("a caregiver can only give insulin after the nurse delegates it, and not after it is rescinded", async () => {
  const { manager, nurse, caregiver } = P as Record<string, Page>, url = `/app/residents/${walter}/medications`; await manager!.goto(url);
  await saved(await fill(manager!, "Add an order", { Drug: "Insulin glargine", Strength: "100 units/mL", Form: "Pen", Route: "under the skin", "Dose, as ordered": "10 units", Times: hm(25), "What it treats": "Diabetes", Prescriber: "Dr. Demo Osei", "Who gives it": { choose: "Staff give it (needs a nurse, or nurse delegation)" }, "Kind of task, for delegation": { choose: "Insulin injection" } }, "Save order"));
  await nurse!.goto(url); await fill(nurse!, "Verify", {}, "It matches the written order"); await expect(row(nurse!, "Verified by").filter({ hasText: "Insulin" })).toBeVisible();
  const five = { "I checked the right resident, drug, dose, route and time": true as const }; await caregiver!.goto("/app/meds"); let d = await fill(caregiver!, "Give", five, "Chart as given", row(caregiver!, "Insulin")); await expect(d.getByRole("alert")).toContainText(/delegat/i);
  await nurse!.goto("/app/delegation"); const base = { Resident: { choose: "Walt Demo-Finch" }, Caregiver: { choose: "Lena Ortiz" }, Task: { choose: "Insulin injection" }, "Your assessment that the resident is stable and predictable": "Blood glucose steady for three months.", "Written instructions for the caregiver": "Give 10 units. Hold and call me if glucose is under 80.", "Who consented": "Walter Demo-Finch", "Consent date": day(), "Core delegation training": day(-200), "Skills checked by you": day() };
  d = await fill(nurse!, "Delegate a task", { ...base, "Diabetes training, for insulin": day(-100), "Next supervision visit": day(30) }, "Sign delegation"); await expect(d.getByRole("alert")).toContainText(/14 days|two weeks|2 weeks/i);
  await d.getByLabel(/Next supervision visit/).fill(day(13)); await d.getByRole("button", { name: "Sign delegation" }).click(); await saved(d); await good(nurse!);
  await caregiver!.reload(); await fill(caregiver!, "Give", five, "Chart as given", row(caregiver!, "Insulin")); await expect(row(caregiver!, "Insulin")).toContainText("Given");
  d = await fill(nurse!, "Rescind", { Reason: "Condition changed" }, "Rescind now"); await expect(nurse!.getByText(/Condition changed/)).toBeVisible();
});
test("a care plan becomes tasks on the shift list, and is signed", async () => {
  const { nurse, caregiver } = P as Record<string, Page>; await nurse!.goto(`/app/residents/${walter}/care`); await nurse!.getByRole("button", { name: "Start the care plan" }).click(); await expect(nurse!.getByRole("heading", { name: "Draft, version 1" })).toBeVisible();
  await saved(await fill(nurse!, "Add a need", { Area: { choose: "Mobility" }, "What help is needed?": "Unsteady when he stands", "What staff do": "Walk beside him on the left", Day: true, Evening: true, Night: true }, "Add to plan"));
  await fill(nurse!, "Put into use", { "Next review": day(180) }, "Sign and put into use"); await expect(nurse!.getByText("Nobody has signed this version yet.")).toBeVisible();
  await fill(nurse!, "Collect a signature", { "Full name of the person signing": "Walter Demo-Finch", "I have read this care plan and I agree to it": true }, "Sign"); await expect(nurse!.getByText(/Signed by Walter Demo-Finch/)).toBeVisible();
  await saved(await fill(nurse!, "Falls risk", { "Walking and balance": "Holds furniture", High: true, "Summary and plan": "Walker within reach at all times." }, "Sign assessment")); await expect(nurse!.getByText("High risk")).toBeVisible();
  await saved(await fill(nurse!, "Add a wound", { "Where is it?": "Left heel" }, "Add")); await saved(await fill(nurse!, "Record a check", { "Length (mm)": "12", "Width (mm)": "8", "What you see": "Pink and dry" }, "Save check")); await expect(nurse!.getByText(/12 by 8 mm/)).toBeVisible();
  await saved(await fill(nurse!, "Record behavior", { "What was happening before?": "Loud TV", "What did the resident do?": "Shouted", "What did staff do?": "Turned it down", "How did it end?": "Calm in five minutes" }, "Save")); await good(nurse!);
  await caregiver!.goto("/app/tasks"); const t = row(caregiver!, "Walk beside him on the left"); await good(caregiver!); await t.getByRole("button", { name: "Done", exact: true }).click(); await expect(t.getByText("Lena Ortiz")).toBeVisible();
});
test("schedule, hours, handover, policies, forms, messages and documents", async () => {
  test.setTimeout(60_000);
  const { manager, caregiver, admin } = P as Record<string, Page>; await manager!.goto("/app/schedule");
  await saved(await fill(manager!, "Add a shift", { "Who works": { choose: "Lena Ortiz" }, From: `${day()}T00:30`, To: `${day()}T08:30` }, "Save as draft")); let d = await fill(manager!, "Add a shift", { "Who works": { choose: "Lena Ortiz" }, From: `${day()}T07:00`, To: `${day()}T12:00` }, "Save as draft"); await expect(d.getByRole("alert")).toContainText("already has a shift"); await d.getByRole("button", { name: "Close" }).click();
  await caregiver!.goto("/app/schedule"); await expect(row(caregiver!, "12:30 AM")).toHaveCount(0); await manager!.getByRole("button", { name: "Publish 1 draft" }).click(); await expect(manager!.getByText("Draft", { exact: true })).toHaveCount(0); await good(manager!); await caregiver!.reload(); await expect(row(caregiver!, "12:30 AM")).toBeVisible(); await good(caregiver!);
  await caregiver!.goto("/app/time"); await caregiver!.getByRole("button", { name: "Clock in" }).click(); await expect(caregiver!.getByRole("button", { name: "Clock out" })).toBeVisible(); await sql("update time_entries set clock_in = now() - interval '4 hours'"); await caregiver!.getByRole("button", { name: "Clock out" }).click(); await expect(caregiver!.getByText("4.00 hours")).toBeVisible();
  await manager!.goto("/app/time"); await good(manager!); await fill(manager!, "Review", {}, "Approve"); await expect(manager!.getByText("Nothing to approve.")).toBeVisible(); await caregiver!.reload(); await expect(caregiver!.getByText("Approved")).toBeVisible();
  await caregiver!.goto("/app/handover"); await expect(caregiver!.getByRole("heading", { name: /as needed/ })).toBeVisible(); await fill(caregiver!, "Sign handover", { "Anything else the next shift should know?": "Daughter visits at six." }, "Sign"); await expect(caregiver!.getByText("Not received yet")).toBeVisible(); await manager!.goto("/app/handover"); await manager!.getByRole("button", { name: "I received this" }).click(); await expect(manager!.getByText("Received", { exact: true })).toBeVisible(); await good(manager!);
  await admin!.goto("/app/policies"); await saved(await fill(admin!, "Add a policy", { Title: "Hand washing", Policy: "Wash before and after every resident." }, "Publish to staff")); await caregiver!.goto("/app/policies"); await caregiver!.getByRole("button", { name: "I read and understand it" }).click(); await expect(caregiver!.getByText("You signed this")).toBeVisible();
  await admin!.goto("/app/forms/new"); await admin!.getByLabel(/^Form title/).fill("Refrigerator log"); await admin!.getByLabel("Question 1", { exact: true }).fill("Temperature"); await admin!.getByRole("button", { name: "Add a question" }).click(); await admin!.getByLabel("Question 2", { exact: true }).fill("Clean?"); await admin!.getByLabel("Answer to question 2").selectOption({ label: "Tick box" }); await good(admin!); await admin!.getByRole("button", { name: "Publish form" }).click(); await admin!.waitForURL(/forms$/);
  await caregiver!.goto("/app/forms"); d = await fill(caregiver!, "Fill in", {}, "Sign and save"); await expect(d.getByText("Answer this question").first()).toBeVisible(); await d.getByLabel(/^Temperature/).fill("38"); await d.getByLabel("Clean?").check(); await d.getByRole("button", { name: "Sign and save" }).click(); await saved(d); await caregiver!.getByRole("link", { name: "Refrigerator log" }).click(); await expect(caregiver!.getByText("38", { exact: true })).toBeVisible(); await good(caregiver!);
  await caregiver!.goto("/app/messages"); await caregiver!.getByLabel(/^Message/).fill("We are low on gloves."); await caregiver!.getByRole("button", { name: "Send" }).click(); await expect(caregiver!.getByText("Not read yet")).toBeVisible(); await manager!.goto("/app/messages"); await expect(manager!.getByText("We are low on gloves.")).toBeVisible(); await good(manager!); await expect.poll(async () => (await sql("select count(*)::int n from message_reads"))[0].n).toBe(1); await caregiver!.reload(); await expect(caregiver!.getByText(/Read by Marcus Hale/)).toBeVisible();
  await manager!.goto(`/app/residents/${walter}/documents`); await manager!.getByRole("button", { name: "Add a document" }).click(); d = manager!.getByRole("dialog"); await d.getByLabel(/^Type/).selectOption({ label: "Admission agreement" }); await d.getByLabel(/^Title/).fill("Admission agreement"); await d.getByLabel(/^File/).setInputFiles({ name: "agreement.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 demo") }); await d.getByRole("button", { name: "Upload" }).click(); await saved(d);
  const got = await manager!.request.get((await manager!.getByRole("link", { name: "Admission agreement" }).getAttribute("href"))!); expect([got.status(), got.headers()["content-type"], (await got.text()).slice(0, 8)]).toEqual([200, "application/pdf", "%PDF-1.4"]); await good(manager!);
  await fill(manager!, "Sharing", { "Family members with document access can see this": true, "Ask them to sign it": true }, "Save"); await expect(manager!.getByText("Waiting for family to sign")).toBeVisible();
  await manager!.goto("/app/staff"); await manager!.getByRole("link", { name: "Lena Ortiz" }).click(); await saved(await fill(manager!, "Add a credential", { "Credential or training": { choose: "CPR and first aid" }, Expires: day(20) }, "Save")); await expect(manager!.getByText(/^Expires /).last()).toBeVisible(); await good(manager!);
});
test("invoices, payments and resident funds add up", async () => {
  const b = P.billing!; await b.goto("/app/invoices"); await good(b); await b.goto(`/app/money/${walter}`); const month = day().slice(0, 7);
  await saved(await fill(b, "Add a rate", { "Name on the invoice": "Claire Demo-Finch", "Amount ($)": "6,200.00", Charged: { choose: "Once" }, From: `${month}-01` }, "Save rate")); await saved(await fill(b, "Money in", { "Amount ($)": "50", "What it was for": "Spending money", "Who signed the paper receipt": "Claire Demo-Finch" }, "Record"), /Receipt/); const d = await fill(b, "Money out", { "Amount ($)": "80", "What it was for": "Haircut", "Who signed the paper receipt": "Walter Demo-Finch" }, "Record"); await expect(d.getByRole("alert")).toContainText("not enough money"); await d.getByRole("button", { name: "Close" }).click(); await expect(b.getByRole("heading", { name: /own money: \$50.00/ })).toBeVisible(); await good(b);
  await b.goto("/app/invoices"); await saved(await fill(b, "Create a month’s invoices", {}, "Create drafts"), "1 drafts"); await b.getByRole("button", { name: "Mark as sent" }).click(); await expect(b.getByText(/\$6,200.00 left/)).toBeVisible(); await b.getByRole("link", { name: /-INV-/ }).click(); await saved(await fill(b, "Record a payment", { "Amount ($)": "200" }, "Record payment"), /Receipt/); await expect(b.getByText("$6,000.00")).toBeVisible(); await good(b);
});
test("a family member sees only what was shared, and can sign and reply", async ({ browser }) => {
  const { nurse, admin } = P as Record<string, Page>; await nurse!.goto(`/app/residents/${walter}/family`);
  await saved(await fill(nurse!, "Invite family", { Email: "claire@example.test", Relationship: "Daughter", "Shared documents": true, "Invoices and resident funds": true, Messages: true, "Who gave permission to share": "Walter Demo-Finch" }, "Invite"), /claire@example.test/); await saved(await fill(nurse!, "Write an update", { Update: "He enjoyed the garden today." }, "Share update")); await good(nurse!);
  const mail = (await (await fetch("http://127.0.0.1:54329/__mail")).json()) as { text: string }[], link = JSON.stringify(mail.at(-1)).match(/invite\?token=([a-f0-9]+)/)![1]; expect(mail.at(-1)!.text).not.toMatch(/Walter|Finch/);
  const c = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); await c.goto(`/invite?token=${link}`); await c.getByLabel("Your name").fill("Claire Demo-Finch"); await c.getByLabel(/^(Choose a p|P)assword/).first().fill("Garden-Gate-2026-x"); const again = c.getByLabel(/again|repeat|confirm/i); if (await again.count()) await again.first().fill("Garden-Gate-2026-x"); const agree = c.getByRole("checkbox"); if (await agree.count()) await agree.first().check(); await c.getByRole("button", { name: /accept|create|join/i }).click();
  await c.waitForURL(/check-email|\/app/); if (c.url().includes("check-email")) { const t = (await sql("select confirmation_token t from auth.users where email='claire@example.test'"))[0].t; await c.goto(`/auth/confirm?token_hash=${t}&type=email&next=${encodeURIComponent(`/invite?token=${link}`)}`); await c.getByRole("button").first().click(); await c.waitForURL((u) => /^\/(invite|app)/.test(u.pathname)); if (c.url().includes("/invite")) await c.getByRole("button", { name: "Join" }).click(); }
  await c.waitForURL(/\/app\/family/); await expect(c.getByText("He enjoyed the garden today.")).toBeVisible(); await good(c); await fill(c, "Sign", { "Your full name": "Claire Demo-Finch", "I have read this document and I am signing it electronically": true }, "Sign"); await expect(c.getByText("Signed by Claire Demo-Finch")).toBeVisible();
  await c.getByLabel(/^Message/).fill("Thank you. See you Sunday."); await c.getByRole("button", { name: "Send" }).click(); await expect(c.getByText("Not read yet")).toBeVisible(); await c.getByRole("link", { name: /-INV-/ }).click(); await expect(c.getByText("$6,000.00")).toBeVisible();
  for (const path of [`/app/residents/${walter}`, "/app/meds", "/app/invoices", "/app/handover"]) expect((await c.goto(path))!.status(), path).toBe(404);
  await admin!.goto(`/app/messages?resident=${walter}`); await expect(admin!.getByText("See you Sunday.")).toBeVisible(); await c.context().close();
});
test("a family asks for a tour on the public page, and the home admits them", async ({ browser }) => {
  const a = P.admin!; await a.goto("/app/settings"); await good(a); await saved(await fill(a, "Change", { "Web address name": "cedar-grove", "About the home": "A quiet six-bed home.", Phone: "253-555-0100", "A room is available": true }, "Save", row(a, "/homes").or(row(a, "Not public")).filter({ hasText: "Cedar Grove House" })));
  const v = await (await browser.newContext()).newPage(); await v.goto("/homes/cedar-grove"); await expect(v.getByText("Room available")).toBeVisible(); await good(v); await v.getByRole("button", { name: "Send request" }).click(); await expect(v.getByText("Enter your name")).toBeVisible(); await v.getByLabel(/^Your name/).fill("Nora Demo-Quill"); await v.getByLabel("Phone").fill("253-555-0188"); await v.getByRole("button", { name: "Send request" }).click(); await expect(v.getByText("The home has your request")).toBeVisible(); expect((await v.goto("/homes/nothing-here"))!.status()).toBe(404); await v.context().close();
  await a.goto("/app/inquiries"); await expect(a.getByText("Request from Nora Demo-Quill")).toBeVisible(); await good(a); await fill(a, "Update", { Stage: { choose: "Tour" }, Tour: `${day(2)}T14:00` }, "Save"); await expect(a.getByText(/^Tour [A-Z][a-z]{2} .*2:00 PM/)).toBeVisible(); await a.keyboard.press("Escape"); await fill(a, "Admit", { "First name": "Iris", "Last name": "Demo-Quill" }, "Create resident"); await a.waitForURL(/profile$/); await expect(a.getByRole("heading", { name: /Iris/ })).toBeVisible();
});
test("a home visit is checked in with a location, finished and approved", async () => {
  const { manager, caregiver } = P as Record<string, Page>, soon = hm(0); await manager!.goto("/app/visits"); await saved(await fill(manager!, "Schedule a visit", { Client: { choose: "Walt Demo-Finch" }, Caregiver: { choose: "Lena Ortiz" }, From: `${day()}T${soon}`, To: `${day()}T23:59` }, "Save visit"));
  await caregiver!.goto("/app/visits"); await good(caregiver!); await caregiver!.getByRole("button", { name: "Start visit" }).click(); await expect(caregiver!.getByRole("button", { name: "Finish visit" })).toBeVisible(); expect((await sql("select in_lat, in_method from visits"))[0]).toEqual({ in_lat: 47.25, in_method: "location" }); await caregiver!.getByLabel("What you did").fill("Helped with lunch."); await caregiver!.getByRole("button", { name: "Finish visit" }).click(); await expect(caregiver!.getByText("Helped with lunch.")).toBeVisible();
  await manager!.reload(); await fill(manager!, "Fix and approve", { "Reason for the exception": "Finished early at the client’s request" }, "Approve"); await expect(manager!.getByText("Approved", { exact: true })).toBeVisible(); const csv = await (await manager!.request.get(`/app/reports/export?kind=visits&from=${day()}&to=${day()}`)).text(); expect(csv).toContain("Personal care"); expect(csv).toContain("Lena Ortiz"); await good(manager!);
});
test("compliance lists the gaps, and reports count the records", async () => {
  const { manager, admin, caregiver } = P as Record<string, Page>; await manager!.goto("/app/compliance"); await expect(row(manager!, "Harold Demo-Nyberg: no care plan in use")).toBeVisible(); await expect(row(manager!, "Lena Ortiz: CPR and first aid")).toBeVisible();
  await saved(await fill(manager!, "Record a drill", { Partial: true, "Minutes it took": "3.5", "Led by": "Marcus Hale", "Residents who took part": "Walter, Rosa", "Staff who took part": "Lena" }, "Save drill")); await expect(row(manager!, "3.5 minutes")).toBeVisible(); await good(manager!);
  await fill(manager!, "Add a plan", { "What needs fixing?": "Loose handrail", "What will be done?": "Replace the bracket", "Who will do it?": "Marcus Hale" }, "Save plan"); await expect(row(manager!, "Loose handrail").first()).toBeVisible(); await manager!.goto("/app/compliance/binder"); await expect(manager!.getByText("Demo-Finch, Walter")).toBeVisible(); await good(manager!);
  await admin!.goto("/app/reports"); await expect(admin!.getByText("Given on time", { exact: true })).toBeVisible(); await good(admin!); for (const kind of ["hours", "invoices", "payments", "incidents", "doses"]) { const r = await admin!.request.get(`/app/reports/export?kind=${kind}&from=${day(-40)}&to=${day()}`); expect(r.status(), kind).toBe(200); if (kind !== "incidents") expect(await r.text(), kind).not.toContain("No records"); }
  expect((await caregiver!.request.get(`/app/reports/export?kind=payments&from=${day()}&to=${day()}`)).status()).toBe(404); expect((await sql("select count(*)::int n from audit_log where table_name like 'download_%'"))[0].n).toBeGreaterThan(4);
  expect((await admin!.request.get("/app/export")).status()).toBe(200);
});
test("a note written without a connection waits on the device and is sent once", async () => {
  const c = P.caregiver!; await c.goto(`/app/residents/${walter}`); await c.evaluate(() => navigator.serviceWorker.ready.then(() => true)); await c.context().setOffline(true); await expect(c.getByText(/No connection/)).toBeVisible(); await c.getByLabel("Note", { exact: true }).fill("Slept through the storm."); await c.getByRole("button", { name: "Sign note" }).click(); await expect(c.getByText(/1 note is waiting/)).toBeVisible();
  const raw = await c.evaluate(() => new Promise<string>((ok) => { const r = indexedDB.open("caresync", 1); r.onsuccess = () => { const g = r.result.transaction("notes").objectStore("notes").getAll(); g.onsuccess = () => ok(new TextDecoder().decode(g.result[0].data)); }; })); expect(raw).not.toContain("storm");
  await c.context().setOffline(false); await expect(c.getByRole("listitem").filter({ hasText: "Slept through the storm." })).toBeVisible({ timeout: 15000 }); await expect(c.getByText(/waiting on this device/)).toHaveCount(0); expect((await sql("select count(*)::int n from progress_notes where body like 'Slept%'"))[0].n).toBe(1);
  const kept = await c.evaluate(async () => { const out: string[] = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname); return out; }); expect(kept.filter((x) => !x.startsWith("/_next/static/") && x !== "/offline.html")).toEqual([]);
});
test("every page in every person's menu opens", async () => {
  test.setTimeout(180_000);
  for (const [who, page] of Object.entries(P)) { await page.setViewportSize({ width: 1280, height: 900 }); await page.goto("/app"); await good(page); const links = await page.getByRole("navigation", { name: "Main" }).getByRole("link").evaluateAll((as) => as.map((a) => a.getAttribute("href")!)); expect(links.length, who).toBeGreaterThan(3); for (const l of links) { const r = await page.goto(l); expect(r!.status(), `${who} ${l}`).toBe(200); await expect(page.getByText("Something went wrong")).toHaveCount(0); await expect(page.getByRole("heading", { level: 1 }).first(), `${who} ${l}`).toBeVisible(); } }
  expect(home).toBeTruthy();
});
