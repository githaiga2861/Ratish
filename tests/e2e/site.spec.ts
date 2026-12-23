import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import pg from "pg";
import { adminUrl } from "../support/database.mjs";

let errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors = [];
  // The photos come from a site this test machine can't reach, so a blank picture stands in.
  await page.route(/_next\/image\?url=https/, (r) => r.fulfill({ contentType: "image/svg+xml", body: "<svg xmlns='http://www.w3.org/2000/svg'/>" }));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
});
test.afterEach(() => expect(errors).toEqual([]));

async function leads(email: string) {
  const url = new URL(adminUrl);
  url.pathname = "/caresync_local";
  const db = new pg.Client(url.href);
  await db.connect();
  try { return (await db.query("select kind, name, details from app.sales_leads where email=$1", [email])).rows; } finally { await db.end(); }
}

test("every page loads, is described, has no broken links and passes accessibility checks", async ({ page }) => {
  test.setTimeout(240_000);
  const queue = ["/"], seen = new Set(queue), titles = new Map<string, string>();
  while (queue.length) {
    const path = queue.shift()!;
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(200);
    await expect(page.locator("h1"), path).toHaveCount(1);
    const title = await page.title();
    expect(titles.get(title), `${path} repeats a title`).toBeUndefined();
    titles.set(title, path);
    if (path !== "/login") expect((await page.locator('meta[name="description"]').getAttribute("content"))?.length, path).toBeGreaterThan(20);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(axe.violations.map((v) => `${path}: ${v.id} ${v.nodes[0]?.html}`)).toEqual([]);
    for (const w of [360]) {
      await page.setViewportSize({ width: w, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} fits a ${w}px phone`).toBe(true);
      await page.setViewportSize({ width: 1280, height: 800 });
    }
    for (const href of await page.locator("a[href^='/']").evaluateAll((a) => a.map((x) => new URL((x as HTMLAnchorElement).href).pathname)))
      if (!seen.has(href) && !href.startsWith("/forgot")) { seen.add(href); queue.push(href); }
  }
  expect(seen.size).toBeGreaterThan(40);
});

test("the opening demo carries a refusal from the caregiver to the office", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Given" }).click();
  await page.getByRole("button", { name: "Refused" }).click();
  await page.getByRole("button", { name: "Nausea" }).click();
  await expect(page.getByText("Sent to the nurse:")).toBeVisible();
  await expect(page.getByText("Refused, nausea")).toBeVisible();
  await page.getByRole("button", { name: "Given" }).click();
  await expect(page.getByText("Med pass complete")).toBeVisible();
});

test("demo, contact and newsletter forms save to the database", async ({ page }) => {
  await page.goto("/demo");
  await page.getByLabel("Your name").fill("Pat Moss");
  await page.getByLabel("Work email").fill("demo@example.test");
  await page.getByLabel("Organization name").fill("Moss House");
  await page.getByLabel(/What would you like/).fill("Nurse delegation");
  await page.getByRole("main").getByRole("button", { name: "Request a demo" }).click();
  await expect(page.getByText("email you to agree a time")).toBeVisible();
  expect((await leads("demo@example.test"))[0].details.message).toBe("Nurse delegation");

  await page.goto("/contact?topic=security");
  await expect(page.getByLabel("Topic")).toHaveValue("security");
  await page.getByLabel("Your name").fill("Pat Moss");
  await page.getByLabel("Work email").fill("contact@example.test");
  await page.getByLabel("Message").fill("Please send your BAA.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Your message has been sent")).toBeVisible();
  expect(await leads("contact@example.test")).toHaveLength(1);

  await page.goto("/resources");
  await page.getByLabel("Email").fill("news@example.test");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText("You’re on the list.")).toBeVisible();
  expect(await leads("news@example.test")).toHaveLength(1);
});

test("menus work by keyboard and on a phone", async ({ page }) => {
  await page.goto("/");
  const product = page.getByRole("button", { name: "product" });
  await product.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: "Nurse Delegation" }).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(product).toBeFocused();
  await expect(product).toHaveAttribute("aria-expanded", "false");
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("banner").getByRole("link", { name: "Compliance" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Compliance" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible();
});

test("the trial terms and payment methods are clear before anyone signs up", async ({ page }) => {
  for (const path of ["/", "/pricing", "/start-trial"]) {
    await page.goto(path);
    const main = page.getByRole("main");
    await expect(main.getByText(/A payment method is required to start/).first()).toBeVisible();
    await expect(main.getByText(/renews automatically at the price shown/).first()).toBeVisible();
    for (const name of ["Visa", "Mastercard", "American Express", "Discover", "Apple Pay", "Google Pay", "PayPal"]) await expect(main.getByText(name, { exact: true }).first()).toBeVisible();
    expect(await page.content()).not.toMatch(/no card|without a card/i);
  }
});
