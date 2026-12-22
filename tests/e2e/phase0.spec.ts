import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { adminUrl } from "../support/database.mjs";
import { totp } from "../support/supabase-standin.mjs";

const PASSWORD = "CareSync-Demo-2026";
let errors: string[] = [];

test.beforeEach(({ page }) => {
  errors = [];
  page.on("console", (m) => { if (m.type() === "error" && !/status of 404/.test(m.text())) errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
});
test.afterEach(() => expect(errors, "browser console must be clean").toEqual([]));

async function password(page: Page, who: string, pw = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Work email").fill(`${who}@demo.caresync.test`);
  await page.getByLabel("Password").fill(pw);
  await page.getByRole("button", { name: "Sign in" }).click();
}
async function signIn(page: Page, who: string) {
  await password(page, who);
  await page.waitForURL(/\/mfa/);
  let secret = await savedSecret(who);
  if (!secret) {
    await page.getByRole("button", { name: "Set up authenticator" }).click();
    secret = (await page.getByTestId("totp-secret").textContent())!;
    await expect.poll(() => page.getByAltText(/QR code/).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  }
  await page.getByLabel("6-digit code").fill(totp(secret));
  await page.getByRole("button", { name: /continue/i }).click();
}
async function sql(text: string, params: unknown[] = []) {
  const url = new URL(adminUrl);
  url.pathname = "/caresync_local";
  const db = new pg.Client(url.href);
  await db.connect();
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
}
const savedSecret = async (who: string): Promise<string | undefined> =>
  (await sql("select secret from auth.mfa_factors f join auth.users u on u.id=f.user_id where u.email=$1 and f.status='verified'", [`${who}@demo.caresync.test`]))[0]?.secret;

test("admin sets up MFA, sees real numbers, and is asked for a code next time", async ({ page, context }) => {
  await signIn(page, "admin");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByText("33% of 12 licensed beds")).toBeVisible();
  for (const c of await context.cookies()) if (c.name.startsWith("sb-")) expect(c.httpOnly, c.name).toBe(true);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/login/);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login/);

  await password(page, "admin");
  await page.waitForURL(/\/mfa/);
  await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
  await page.goto("/app/residents");
  await expect(page).toHaveURL(/\/mfa/);
  const wrong = totp((await savedSecret("admin"))!) === "000000" ? "111111" : "000000";
  await page.getByLabel("6-digit code").fill(wrong);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("That code didn’t work")).toBeVisible();
});

test("admin adds a facility; mistakes and lost connections keep what was typed", async ({ page, context }) => {
  await signIn(page, "admin");
  await page.waitForURL(/\/app$/);
  await page.getByRole("link", { name: "Facilities" }).click();
  await page.getByRole("button", { name: "Add facility" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Facility name").fill("Maple Row");
  await dialog.getByLabel("Licensed beds").fill("lots");
  await dialog.getByRole("button", { name: "Add facility" }).click();
  await expect(dialog.getByText("Enter the number of licensed beds")).toBeVisible();
  await expect(dialog.getByLabel("Facility name")).toHaveValue("Maple Row");

  await dialog.getByLabel("Licensed beds").fill("6");
  await context.setOffline(true);
  await dialog.getByRole("button", { name: "Add facility" }).click();
  await expect(dialog.getByText(/^Not saved/)).toBeVisible();
  await expect(dialog.getByLabel("Facility name")).toHaveValue("Maple Row");
  await context.setOffline(false);
  errors = errors.filter((e) => !/ERR_INTERNET_DISCONNECTED/.test(e));

  await dialog.getByRole("button", { name: "Add facility" }).dblclick();
  await expect(dialog.getByText("Maple Row was added.")).toBeVisible();
  expect(await sql("select 1 from facilities where name='Maple Row'")).toHaveLength(1);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("cell", { name: "Maple Row" })).toBeVisible();
  await page.getByRole("link", { name: "Audit log" }).click();
  await expect(page.getByRole("row", { name: /Facility added Dana Whitlock/ })).toBeVisible();
});

test("a caregiver sees assigned residents only, and loses access the moment they are deactivated", async ({ page, browser }) => {
  await password(page, "caregiver");
  await page.waitForURL(/\/app$/);
  await page.getByRole("link", { name: "Residents" }).click();
  await expect(page.getByRole("cell", { name: "Demo-Finch, Walter" })).toBeVisible();
  await expect(page.getByText("Demo-Lind")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Audit log" })).toHaveCount(0);

  const admin = await browser.newPage();
  await signIn(admin, "admin");
  await admin.waitForURL(/\/app$/);
  await admin.goto("/app/staff");
  const row = admin.getByRole("row", { name: /Lena Ortiz/ });
  await row.getByRole("button", { name: "Deactivate" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Deactivate" }).click();
  await expect(row.getByText("Deactivated", { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByText("Demo-Finch")).toHaveCount(0);
  await expect(page).toHaveURL(/\/start/);
  await sql("update memberships set status='active' where email like 'caregiver@%'");
  await admin.close();
});

test("a delegating nurse switches between two homes without mixing them", async ({ page }) => {
  await signIn(page, "nurse");
  await page.waitForURL(/\/app$/);
  await page.getByLabel("Workspace").selectOption({ label: "Demo: Cedar Grove Care" });
  await expect(page.getByText("Demo: Cedar Grove Care", { exact: true }).last()).toBeVisible();
  await page.goto("/app/residents");
  await expect(page.getByText("Demo-Finch")).toBeVisible();
  await expect(page.getByText("Demo-Vance")).toHaveCount(0);
});

test("Super Admin suspends an organization, which becomes read-only", async ({ page, browser }) => {
  await signIn(page, "platform");
  await page.waitForURL(/\/platform/);
  const row = page.getByRole("row", { name: /Cedar Grove Care/ });
  await row.getByRole("button", { name: "Suspend" }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("Test suspension");
  await page.getByRole("dialog").getByRole("button", { name: "Suspend" }).click();
  await expect(row.getByText("Suspended", { exact: true })).toBeVisible();

  const admin = await browser.newPage();
  await signIn(admin, "admin");
  await expect(admin.getByText("This workspace is read-only")).toBeVisible();
  await admin.goto("/app/facilities");
  await expect(admin.getByRole("button", { name: "Add facility" })).toHaveCount(0);
  await admin.goto("/app/audit");
  await expect(admin.getByRole("row", { name: /CareSync staff Test suspension/ })).toBeVisible();
  const response = await admin.goto("/platform");
  expect(response?.status()).toBe(404);
  await admin.close();
  await sql("update organisations set status='active'");
});

test("five wrong passwords lock the account, even against the right one", async ({ page }) => {
  for (let i = 0; i < 4; i++) {
    await password(page, "other", "wrong-password");
    await expect(page.getByText("That email and password don’t match.")).toBeVisible();
  }
  await password(page, "other", "wrong-password");
  await expect(page.getByText(/Too many attempts/)).toBeVisible();
  await password(page, "other");
  await expect(page.getByText(/Too many attempts/)).toBeVisible();
});

test("an idle session is signed out", async ({ page }) => {
  await page.clock.install();
  await password(page, "caregiver");
  await page.waitForURL(/\/app$/);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.clock.runFor(14.5 * 60_000);
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.clock.runFor(60_000);
  await page.waitForURL(/reason=idle/);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login/);
});

test("Super Admin reads and updates a website request", async ({ page }) => {
  await sql("insert into app.sales_leads (kind,name,email,details) values ('demo','Robin Vale','robin@example.test','{\"organisation\":\"Vale House\"}')");
  await signIn(page, "platform");
  await page.waitForURL(/\/platform/);
  await page.getByRole("link", { name: "Website requests" }).click();
  const row = page.getByRole("row", { name: /Robin Vale/ });
  await row.getByRole("button", { name: "Open" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Vale House")).toBeVisible();
  await dialog.getByLabel("Status").selectOption("contacted");
  await dialog.getByRole("button", { name: "Save status" }).click();
  await expect(row.locator("span", { hasText: /^Contacted$/ })).toBeVisible();
});
