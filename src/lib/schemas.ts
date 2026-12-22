import { z } from "zod";
import { readDate } from "./csv";
import { documents, inviteRoles, orgTypes, timezones, topics } from "./options";

const name = (label: string) => z.string().trim().min(2, `Enter ${label}`).max(160, "Use 160 characters or fewer");
const state = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Use the two-letter state code");
const timezone = z.enum(Object.keys(timezones) as [keyof typeof timezones], "Choose a time zone");
const optional = z.string().trim().max(160).transform((v) => v || null);

export const loginSchema = z.object({ email: z.email("Enter your work email"), password: z.string().min(1, "Enter your password") });
export const emailSchema = loginSchema.pick({ email: true });
export const codeSchema = z.object({ code: z.string().transform((v) => v.replace(/\s/g, "")).pipe(z.string().regex(/^\d{6}$/, "Enter the 6-digit code")) });
export const passwordSchema = z
  .object({ password: z.string().min(12, "Use at least 12 characters").max(72, "Use 72 characters or fewer"), confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "The passwords don’t match" });
export const organisationSchema = z.object({
  display_name: name("your name"), name: name("the organization name"),
  org_type: z.enum(Object.keys(orgTypes) as [keyof typeof orgTypes], "Choose a type"), state, timezone,
});
export const facilitySchema = z.object({
  name: name("the facility name"), licence_number: optional,
  capacity: z.coerce.number("Enter the number of licensed beds").int("Use a whole number").min(1, "Enter at least 1").max(2000, "Enter 2,000 or fewer"),
  address_line1: optional, city: optional, state, postal_code: optional, timezone,
});

const count = (label: string) => z.coerce.number(`Enter ${label}`).int("Use a whole number").min(1, "Enter at least 1").max(10000, "Enter a smaller number");
const lead = { email: z.email("Enter a valid email address").max(254), name: name("your name") };
const org = { organisation: name("the organization name"), org_type: organisationSchema.shape.org_type, state, facilities: count("the number of facilities") };
const message = z.string().trim().max(2000, "Use 2,000 characters or fewer");
export const leadSchemas = {
  demo: z.object({ ...lead, ...org, preferred: z.string().trim().max(200).transform((v) => v || null), message: message.transform((v) => v || null) }),
  contact: z.object({ ...lead, topic: z.enum(Object.keys(topics) as [keyof typeof topics]), message: message.min(10, "Write a sentence or two") }),
  newsletter: z.object({ email: lead.email }),
};

export const signUpSchema = organisationSchema.extend({
  email: lead.email, password: z.string().min(12, "Use at least 12 characters").max(72, "Use 72 characters or fewer"),
  facilities: count("the number of facilities"), beds: count("the number of residents or clients"),
});
/** What we keep with the account until the email address is confirmed. */
export const pendingOrgSchema = organisationSchema.extend({ facilities: count("facilities"), beds: count("beds") });
export const inviteAccountSchema = signUpSchema.pick({ display_name: true, password: true });

export const profileSchema = z.object({
  legal_name: name("the legal name"), npi: z.string().trim().regex(/^(\d{10})?$/, "An NPI has 10 digits").transform((v) => v || null),
  address_line1: optional, city: optional, postal_code: optional,
});
export const inviteSchema = z.object({
  email: lead.email, role: z.enum(Object.keys(inviteRoles) as [keyof typeof inviteRoles], "Choose a role"),
  access_until: z.string().transform((v) => v || null).refine((v) => v === null || readDate(v) !== null, "Enter a date"),
}).refine((v) => v.role !== "licensor" || v.access_until, { path: ["access_until"], message: "Choose the last day of access" });

const date = (label: string) => z.string().trim().transform((v, ctx) => {
  if (!v) return null;
  const d = readDate(v);
  if (!d || d < "1900-01-01") { ctx.addIssue({ code: "custom", message: `${label} isn’t a date we can read. Use 2/11/2026` }); return z.NEVER; }
  return d;
});
export const residentSchema = z.object({
  first_name: z.string().trim().min(1, "Enter a first name").max(80), last_name: z.string().trim().min(1, "Enter a last name").max(80),
  preferred_name: optional, room: optional,
  date_of_birth: date("Date of birth").refine((v) => !v || v <= new Date().toISOString().slice(0, 10), "Date of birth is in the future"),
  admitted_on: date("Admission date"),
});

const time = z.string().trim().regex(/^([01]?\d|2[0-3]):[0-5]\d$/, "Enter a time").transform((v) => v.padStart(5, "0"));
export const hoursSchema = z.object({
  day_start: time, evening_start: z.union([z.literal("").transform(() => null), time]), night_start: time,
  med_pass_times: z.string().transform((v) => [...new Set(v.split(/[,\s]+/).filter(Boolean))]).pipe(z.array(time, "Enter times such as 08:00, 12:00").min(1, "Enter at least one time").max(12, "Enter 12 times or fewer")).transform((v) => v.sort()),
}).refine((v) => v.day_start < v.night_start && (!v.evening_start || (v.day_start < v.evening_start && v.evening_start < v.night_start)), { path: ["evening_start"], message: "Shifts must run in order: day, evening, night" });
export const rulesSchema = z.object({
  note_expectation: z.enum(["per_shift", "per_day"]), idle_timeout_minutes: z.coerce.number("Enter minutes").int("Use a whole number").min(2, "Use 2 to 60 minutes").max(60, "Use 2 to 60 minutes"),
  required_documents: z.array(z.enum(Object.keys(documents) as [keyof typeof documents])),
});

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of error.issues) out[String(i.path[0])] ??= i.message;
  return out;
}
