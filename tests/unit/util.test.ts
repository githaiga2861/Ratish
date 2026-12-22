import { describe, expect, it } from "vitest";
import { codeSchema, facilitySchema, passwordSchema } from "@/lib/schemas";
import { formatDate, formatTime, friendlyError, safePath } from "@/lib/util";

describe("safePath", () => {
  it.each(["/app", "/reset-password", "/app/audit?before=9"])("allows %s", (p) => expect(safePath(p)).toBe(p));
  it.each(["//evil.test", "https://evil.test", "/\\evil.test", "javascript:alert(1)", "", null, "/a\nb"])("rejects %j", (p) => expect(safePath(p)).toBe("/app"));
});
describe("times and dates", () => {
  it("shows the facility zone, including across daylight saving", () => {
    expect(formatTime("2026-12-22T04:30:00Z", "America/Los_Angeles")).toMatch(/Dec 21, 2026.*8:30\sPM PST/);
    expect(formatTime("2026-07-01T04:30:00Z", "America/Los_Angeles")).toMatch(/Jun 30, 2026.*9:30\sPM PDT/);
  });
  it("never shifts a plain date", () => expect(formatDate("2026-02-11")).toBe("Feb 11, 2026"));
});
describe("form rules", () => {
  it("accepts a code typed with a space", () => expect(codeSchema.parse({ code: "123 456" }).code).toBe("123456"));
  it("needs matching passwords of 12 or more", () => {
    expect(passwordSchema.safeParse({ password: "short", confirm: "short" }).success).toBe(false);
    expect(passwordSchema.safeParse({ password: "long-enough-password", confirm: "different" }).success).toBe(false);
  });
  it.each(["", "0", "abc", "2.5", "9999"])("rejects %j beds", (capacity) =>
    expect(facilitySchema.safeParse({ name: "Home", licence_number: "", capacity, address_line1: "", city: "", state: "wa", postal_code: "", timezone: "America/Denver" }).success).toBe(false));
});
it("never shows raw database errors", () => {
  expect(friendlyError({ code: "42501", message: 'new row violates row-level security policy for table "residents"' })).not.toMatch(/row-level|table/);
  expect(friendlyError({ code: "XX000", message: "secret detail" })).not.toMatch(/secret/);
  expect(friendlyError({ code: "23514", message: 'new row violates check constraint "x"' })).not.toMatch(/constraint/);
});
