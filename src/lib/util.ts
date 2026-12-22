export type FormState = { error?: string; fields?: Record<string, string>; ok?: string; redirectTo?: string; links?: { label: string; url: string }[] };

/** Only allow redirects to paths inside this app. */
export function safePath(value: unknown, fallback = "/app"): string {
  if (typeof value !== "string" || !/^\/(?![/\\])[^\\\s]*$/.test(value)) return fallback;
  return value;
}

/** Clinical and audit times always show the zone they are in. */
export function formatTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone, month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
  }).format(new Date(iso));
}

/** For plain dates such as admissions, which must never shift with the time zone. */
export function formatDate(date: string | null): string {
  if (!date) return "Not set";
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", dateStyle: "medium" }).format(new Date(`${date}T00:00:00Z`));
}

/** Turn a database refusal into something a person can act on. */
export function friendlyError(error: { code?: string; message: string }): string {
  if (error.code === "42501") return /row-level|permission denied/.test(error.message)
    ? "You don’t have permission to do this, or this workspace is read-only." : `${error.message}.`;
  if (error.code === "23514" && !/violates/.test(error.message)) return `${error.message}.`;
  if (error.code === "CS402") return `${error.message}.`;
  if (error.code === "23505") return "That already exists.";
  return "Something went wrong on our side. Your entries are still here. Please try again.";
}

/** Turns "2026-12-22T14:30", as typed in a time zone, into an exact moment. */
export function fromLocal(value: string, timeZone: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const want = Date.parse(`${value}:00Z`);
  if (Number.isNaN(want)) return null;
  const shown = (ms: number) => Date.parse(`${new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "medium" }).format(ms).replace(" ", "T")}Z`);
  let at = want;
  for (let i = 0; i < 2; i++) at += want - shown(at); // twice, for days when the clocks change
  return new Date(at).toISOString();
}

export function age(birth: string | null, today = new Date()): number | null {
  if (!birth) return null;
  const [y, m, d] = birth.split("-").map(Number) as [number, number, number];
  const before = today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d);
  return today.getFullYear() - y - (before ? 1 : 0);
}
