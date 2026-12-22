import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type Page } from "@playwright/test";
import pg from "pg";
import { adminUrl } from "../support/database.mjs";
import { totp } from "../support/supabase-standin.mjs";

test.describe.configure({ mode: "serial" });
const errors: string[] = [];
let caregiver: Page, nurse: Page, walter: string;
const sql = async (text: string, params: unknown[] = []) => {
  const url = new URL(adminUrl);
  url.pathname = "/caresync_local";
  const db = new pg.Client(url.href);
  await db.connect();
  try { return (await db.query(text, params)).rows; } finally { await db.end(); }
};
async function signIn(browser: Browser, who: string, size: { width: number; height: number }) {
  const page = await (await browser.newContext({ viewport: size })).newPage();
  page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/login");
  await page.getByLabel("Work email").fill(`${who}@demo.caresync.test`);
  await page.getByLabel("Password").fill("CareSync-Demo-2026");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { name: /^(Dashboard|Set up two-step|Enter your code|Two-step)/ }).or(page.getByLabel("6-digit code")).first().waitFor();
  if (page.url().includes("/mfa")) {
    let secret = (await sql("select secret from auth.mfa_factors f join auth.users u on u.id=f.user_id where u.email=$1 and f.status='verified'", [`${who}@demo.caresync.test`]))[0]?.secret;
    if (!secret) { await page.getByRole("button", { name: "Set up authenticator" }).click(); secret = await page.getByTestId("totp-secret").textContent(); }
    await page.getByLabel("6-digit code").fill(totp(secret));
    await page.getByRole("button", { name: /continue/i }).click();
    await page.waitForURL((u) => u.pathname === "/app");
  }
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  return page;
}
async function good(page: Page) {
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(axe.violations.map((v) => `${page.url()} ${v.id} ${v.nodes[0]?.html}`)).toEqual([]);
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 360, height: 780 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${page.url()} fits a phone`).toBe(true);
  await page.setViewportSize(size);
}
const mail = async () => (await (await fetch("http://127.0.0.1:54329/__mail")).json()) as { to: string[]; subject: string; text: string }[];

test.beforeAll(async ({ browser }) => {
  walter = (await sql("select id from residents where first_name='Walter'"))[0].id;
  await sql("update organisations set status='active'");
  caregiver = await signIn(browser, "caregiver", { width: 390, height: 844 });
  nurse = await signIn(browser, "nurse", { width: 1280, height: 860 });
  if (!(await nurse.getByRole("main").getByText("Demo: Cedar Grove Care", { exact: true }).isVisible())) {
    await nurse.getByLabel("Workspace").selectOption({ label: "Demo: Cedar Grove Care" });
    await expect(nurse.getByRole("main").getByText("Demo: Cedar Grove Care", { exact: true })).toBeVisible();
  }
});
test.afterEach(() => expect(errors.splice(0), "browser console must be clean").toEqual([]));

test("a caregiver sees the essentials, then writes a routine and a critical note", async () => {
  await expect(caregiver.getByRole("heading", { name: "No progress note yet" })).toBeVisible();
  await caregiver.getByRole("link", { name: "Walt Demo-Finch" }).click();
  await expect(caregiver.getByText("Penicillin (severe)")).toBeVisible();
  await expect(caregiver.getByText("DNR, POLST on file")).toBeVisible();
  await expect(caregiver.getByText("Stand on his left side.")).toBeVisible();
  await good(caregiver);
  await caregiver.getByRole("button", { name: "Sign note" }).click();
  await expect(caregiver.getByText("Enter a note")).toBeVisible();
  for (const text of ["Ate half of lunch.", "Watched the birds with Lena."]) {
    await caregiver.getByLabel("Note", { exact: true }).fill(text);
    await caregiver.getByRole("button", { name: "Sign note" }).click();
    await expect(caregiver.getByRole("listitem").filter({ hasText: text })).toBeVisible();
    await expect(caregiver.getByLabel("Note", { exact: true })).toHaveValue("");
  }
  await caregiver.getByLabel("Note", { exact: true }).fill("Short of breath after walking to the bathroom.");
  await caregiver.getByLabel("Critical").check();
  await caregiver.getByRole("button", { name: "Sign note" }).click();
  await expect(caregiver.getByText("The nurse and administrator have an alert.")).toBeVisible();
  const sent = (await mail()).filter((m) => m.subject === "An alert needs your review");
  expect(sent[0]!.to).toContain("nurse@demo.caresync.test");
  expect(JSON.stringify(sent)).not.toMatch(/Walt|breath|critical/i);
  await caregiver.goto("/app");
  await expect(caregiver.getByRole("heading", { name: "No progress note yet" })).toHaveCount(0);
});

test("vitals outside the limits alert the nurse; a mistake is struck out, not erased", async () => {
  await caregiver.goto(`/app/residents/${walter}`);
  await caregiver.getByRole("button", { name: "Record vitals" }).click();
  const form = caregiver.getByRole("dialog");
  await form.getByLabel(/Systolic/).first().fill("120");
  await form.getByRole("button", { name: "Save vitals" }).click();
  await expect(form.getByText("Enter both blood pressure numbers.")).toBeVisible();
  await expect(form.getByLabel(/Systolic/).first()).toHaveValue("120");
  await form.getByLabel(/Systolic/).first().fill("172");
  await form.getByLabel(/Diastolic/).first().fill("94");
  await form.getByLabel(/^Temperature/).fill("98.6");
  await form.getByRole("button", { name: "Save vitals" }).click();
  await expect(form.getByText("Systolic blood pressure 172 mmHg, above 160.")).toBeVisible();
  await form.getByLabel(/^Pulse/).fill("210");
  await form.getByRole("button", { name: "Save vitals" }).click();
  await expect(form.getByText("Pulse 210 bpm, above 110.")).toBeVisible();
  await form.getByRole("button", { name: "Close" }).click();
  const wrong = caregiver.locator("li").filter({ hasText: "210 bpm" });
  await wrong.getByRole("button", { name: "Entered by mistake" }).click();
  await caregiver.getByRole("dialog").getByLabel("Reason").fill("Typed 210 for 110");
  await caregiver.getByRole("dialog").getByRole("button", { name: "Mark as a mistake" }).click();
  await expect(wrong.getByText("Typed 210 for 110. Marked by Lena Ortiz, Caregiver.")).toBeVisible();
  await expect(wrong.getByText("210 bpm")).toBeVisible();
  await caregiver.goto(`/app/residents/${walter}/vitals`);
  await expect(caregiver.getByRole("img", { name: /Blood pressure over time/ })).toBeVisible();
  await expect(caregiver.getByRole("row", { name: /172\/94 mmHg Outside/ })).toBeVisible();
  await expect(caregiver.getByRole("button", { name: "Change" })).toHaveCount(0);
  await good(caregiver);
});

test("the nurse follows up, sets limits and amends a note without losing the original", async () => {
  await nurse.goto("/app/alerts");
  await good(nurse);
  const note = nurse.getByRole("listitem").filter({ hasText: "Critical progress note" });
  await note.getByRole("button", { name: "Acknowledge" }).click();
  await expect(note.getByText("Acknowledged by Priya Raman")).toBeVisible();
  await note.getByRole("button", { name: "Write follow-up" }).click();
  await nurse.getByRole("dialog").getByRole("button", { name: "Save follow-up" }).click();
  await expect(nurse.getByText("Write what was done")).toBeVisible();
  await nurse.getByRole("dialog").getByLabel("What was done?").fill("Called Dr. Osei. Oxygen 96% at rest.");
  await nurse.getByRole("dialog").getByRole("button", { name: "Save follow-up" }).click();
  await expect(note).toHaveCount(0);
  await nurse.getByRole("link", { name: "Followed up" }).click();
  await expect(nurse.getByText("Called Dr. Osei. Oxygen 96% at rest.")).toBeVisible();

  await nurse.goto(`/app/residents/${walter}/vitals`);
  await nurse.getByRole("row", { name: /Systolic/ }).getByRole("button", { name: "Change" }).click();
  await nurse.getByRole("dialog").getByLabel(/Alert above/).fill("175");
  await nurse.getByRole("dialog").getByRole("button", { name: "Save limits" }).click();
  await nurse.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(nurse.getByRole("row", { name: /90 to 175 mmHg Priya Raman/ })).toBeVisible();

  await nurse.goto(`/app/residents/${walter}`);
  const entry = nurse.getByRole("listitem").filter({ hasText: "Ate half of lunch." });
  await entry.getByRole("button", { name: "Amend" }).click();
  await nurse.getByRole("dialog").getByLabel("Corrected note").fill("Ate a quarter of lunch.");
  await nurse.getByRole("dialog").getByLabel("Why is it being amended?").fill("Checked the plate");
  await nurse.getByRole("dialog").getByRole("button", { name: "Sign amendment" }).click();
  await expect(entry.getByText("Ate a quarter of lunch.").first()).toBeVisible();
  await expect(entry.getByText("Ate half of lunch.")).toBeVisible();
  await good(nurse);
});

test("the profile, allergies and face sheet stay in step", async () => {
  await nurse.goto(`/app/residents/${walter}/profile`);
  await good(nurse);
  await nurse.getByRole("button", { name: "Edit profile" }).click();
  const dialog = nurse.getByRole("dialog");
  await dialog.getByLabel("Language").fill("English");
  await dialog.getByLabel("Code status").selectOption("full_code");
  await dialog.getByRole("button", { name: "Save profile" }).click();
  await expect(dialog.getByText("Saved.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await nurse.locator("section").filter({ has: nurse.getByRole("heading", { name: "Allergies" }) }).getByRole("button", { name: "Add" }).click();
  await nurse.getByRole("dialog").getByLabel("Allergic to").fill("Latex");
  await nurse.getByRole("dialog").getByRole("button", { name: "Add" }).click();
  await expect(nurse.getByText("Penicillin (severe)").first()).toContainText("Latex");
  await nurse.goto(`/app/face-sheet/${walter}`);
  for (const t of [/Latex.*Penicillin: Trouble breathing \(severe\)/, "Full code", "253-555-0142", /Systolic blood pressure: 172 mmHg/]) await expect(nurse.getByText(t)).toBeVisible();
  await good(nurse);
  await nurse.emulateMedia({ media: "print" });
  await expect(nurse.getByRole("navigation", { name: "Main" })).toBeHidden();
  await nurse.emulateMedia({ media: "screen" });
});

test("a fall is reported on a phone, and an assault can't be closed until the state is told", async () => {
  await caregiver.goto(`/app/residents/${walter}`);
  await caregiver.getByRole("link", { name: "Report an incident" }).click();
  await good(caregiver);
  await caregiver.getByRole("button", { name: "Sign and submit report" }).click();
  await expect(caregiver.getByText("Choose what happened")).toBeVisible();
  await caregiver.getByLabel("What happened?").selectOption("physical_assault");
  await expect(caregiver.getByRole("link", { name: "1-800-562-6078" })).toBeVisible();
  const local = new Date(Date.now() - 3600_000).toLocaleString("sv-SE", { timeZone: "America/Los_Angeles" }).slice(0, 16).replace(" ", "T");
  await caregiver.getByLabel("When").fill(local);
  await caregiver.getByLabel("Where").fill("Dining room");
  await caregiver.getByLabel("No injury").check();
  await caregiver.getByLabel("Describe what happened").fill("Another resident pushed him while waiting for lunch.");
  await caregiver.getByLabel("What did you do right away?").fill("Separated them and stayed with him.");
  await caregiver.getByRole("button", { name: "Sign and submit report" }).click();
  await caregiver.waitForURL(/\/app\/incidents\/[0-9a-f-]{36}/);
  await expect(caregiver.getByText("Report submitted and signed.")).toBeVisible();
  await expect(caregiver.getByRole("heading", { name: "Review" })).toHaveCount(0);
  const url = caregiver.url().split("?")[0]!;
  const saved = (await sql("select occurred_at from incidents where id=$1", [url.split("/").pop()]))[0].occurred_at as Date;
  expect(Math.abs(Date.now() - 3600_000 - saved.getTime())).toBeLessThan(120_000); // the time zone was read correctly

  await nurse.goto(url);
  await good(nurse);
  await nurse.getByRole("button", { name: "Sign and close" }).click();
  await expect(nurse.getByText(/Record these notifications first: .*dshs/)).toBeVisible();
  const record = async (party: string, skip?: string) => {
    await nurse.getByRole("listitem").filter({ hasText: party }).getByRole("button", { name: "Record" }).click();
    const d = nurse.getByRole("dialog");
    if (skip) { await d.getByLabel("This wasn’t needed").check(); await d.getByLabel("Why not?").fill(skip); }
    else { if (party === "DSHS") await expect(d.getByLabel("This wasn’t needed")).toHaveCount(0); await d.getByLabel("Who did you reach?").fill("Front desk"); }
    await d.getByRole("button", { name: "Record" }).click();
    await expect(d.getByText("Recorded.")).toBeVisible();
    await d.getByRole("button", { name: "Close" }).click();
  };
  for (const p of ["Family or representative", "Health care provider", "DSHS"]) await record(p);
  await record("Case manager", "Resident is private pay");
  await record("Law enforcement", "No injury, first event between them");
  await expect(nurse.getByText("Everything is recorded.")).toBeVisible();
  await nurse.getByLabel("Investigation").fill("Crowding at the door before lunch.");
  await nurse.getByLabel("Corrective action").fill("Seat residents in two groups.");
  await nurse.getByRole("button", { name: "Save review" }).click();
  await expect(nurse.getByText("Saved.")).toBeVisible();
  await nurse.getByRole("button", { name: "Sign and close" }).click();
  await expect(nurse.getByText(/Priya Raman, RN, Registered Nurse/).last()).toBeVisible();
  await expect(nurse.getByRole("button", { name: "Record" })).toHaveCount(0);
  await nurse.goto("/app/incidents");
  await expect(nurse.getByRole("row", { name: /Physical assault Walt Demo-Finch .* Closed/ })).toBeVisible();
  await good(nurse);
});

test("a caregiver can't open someone else's resident, and discharge closes the record", async () => {
  const rosa = (await sql("select id from residents where first_name='Rosa'"))[0].id;
  expect((await caregiver.goto(`/app/residents/${rosa}`))?.status()).toBe(404);
  expect((await caregiver.goto("/app/alerts"))?.status()).toBe(404);
  await nurse.goto(`/app/residents/${rosa}/profile`);
  await nurse.getByRole("button", { name: "Record no known allergies" }).click();
  await expect(nurse.getByText("No known allergies").first()).toBeVisible();
  await nurse.getByRole("button", { name: "Change status" }).click();
  await nurse.getByRole("dialog").getByLabel("Status").selectOption("discharged");
  await nurse.getByRole("dialog").getByRole("button", { name: "Change status" }).click();
  await expect(nurse.getByText("This record was closed on")).toBeVisible();
  await expect(nurse.getByRole("button", { name: "Edit profile" })).toHaveCount(0);
  expect((await sql("select 1 from audit_log where action='view' and record_id=$1", [rosa])).length).toBeGreaterThan(0);
});
