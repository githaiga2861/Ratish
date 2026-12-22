import { expect, it, describe } from "vitest";
import { industries } from "@/content/industries";
import { moduleBySlug, modules } from "@/content/modules";
import { comparison, quote } from "@/content/plans";

describe("price calculator", () => {
  it.each([
    [1, 6, false, "essentials", 49, 490], [1, 6, true, "professional", 99, 990], [1, 7, false, "professional", 99, 990],
    [3, 8, true, "professional", 297, 2970], [2, 9, false, "enterprise", null, null],
  ] as const)("%i facilities, %i residents, pro=%s", (f, r, pro, plan, monthly, yearly) => expect(quote(f, r, pro)).toEqual({ plan, monthly, yearly }));
});
it("every module link points to a real module", () => {
  for (const s of [...modules.flatMap((m) => m.connects.map(([x]) => x)), ...industries.flatMap((i) => i.modules)]) expect(moduleBySlug.has(s), s).toBe(true);
});
it("higher plans include everything in lower ones", () => {
  for (const [f, a, b, c] of comparison) expect((!a || b) && (!b || c), f).toBe(true);
});
it("the site never makes claims we have ruled out", async () => {
  const all = JSON.stringify(await Promise.all([import("@/content/modules"), import("@/content/industries"), import("@/content/articles"), import("@/content/site"), import("@/content/plans"), import("@/content/legal")]));
  expect(all).not.toMatch(/DSHS-approved|HIPAA[- ]certified|HIPAA-compliant|organisation/i);
});
