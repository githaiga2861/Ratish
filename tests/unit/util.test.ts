import { describe, expect, it } from "vitest";
import { codeSchema, facilitySchema, passwordSchema } from "@/lib/schemas";
import { age, formatDate, formatTime, friendlyError, fromLocal, safePath } from "@/lib/util";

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

describe("times typed in the home's time zone", () => {
  it.each([
    ["2026-12-22T14:30", "America/Los_Angeles", "2026-12-22T22:30:00.000Z"], ["2026-07-01T14:30", "America/Los_Angeles", "2026-07-01T21:30:00.000Z"],
    ["2026-03-08T01:59", "America/Los_Angeles", "2026-03-08T09:59:00.000Z"], ["2026-03-08T03:00", "America/Los_Angeles", "2026-03-08T10:00:00.000Z"],
    ["2026-11-01T12:00", "America/New_York", "2026-11-01T17:00:00.000Z"], ["2026-06-01T08:00", "America/Phoenix", "2026-06-01T15:00:00.000Z"],
  ])("%s in %s", (local, tz, utc) => expect(fromLocal(local, tz)).toBe(utc));
  it("refuses nonsense", () => { expect(fromLocal("yesterday", "America/Denver")).toBeNull(); expect(fromLocal("2026-13-45T10:00", "America/Denver")).toBeNull(); });
  it("counts age by birthday", () => expect([age("1941-03-08", new Date(2026, 2, 7)), age("1941-03-08", new Date(2026, 2, 8)), age(null)]).toEqual([84, 85, null]));
});
