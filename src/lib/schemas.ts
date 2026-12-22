import { z } from "zod";
import * as C from "./clinical";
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

const text = (max: number) => z.string().trim().max(max, `Use ${max.toLocaleString("en-US")} characters or fewer`);
const must = (label: string, max = 5000, min = 1) => text(max).min(min, `Enter ${label}`);
const maybe = (max = 300) => text(max).transform((v) => v || null);
const oneOf = <T extends Record<string, string>>(o: T, message = "Choose one") => z.enum(Object.keys(o) as [keyof T & string], message);
const checkbox = z.union([z.literal("on"), z.undefined()]).transform((v) => v === "on");

export const noteSchema = z.object({ body: must("a note", 10000), flag: oneOf(C.flags), at: z.string() });
export const amendSchema = z.object({ body: must("the corrected note", 10000), flag: oneOf(C.flags), reason: must("a reason", 500, 3) });
export const residentProfileSchema = z.object({
  first_name: must("a first name", 80), last_name: must("a last name", 80), preferred_name: maybe(80), pronouns: maybe(40), date_of_birth: date("Date of birth"), room: maybe(40),
  admitted_on: date("Admission date"), admission_source: maybe(), language: maybe(80), religion: maybe(80), cultural_preferences: maybe(2000),
  code_status: oneOf(C.codeStatuses), polst_on_file: checkbox, advance_directives: maybe(2000), diet: maybe(), diet_texture: maybe(), medical_history: maybe(10000), care_instructions: maybe(5000),
});
export const profileItemSchemas = {
  resident_contacts: z.object({ name: must("a name", 160), relationship: must("the relationship", 80), phone: maybe(40), email: z.union([z.literal("").transform(() => null), z.email("Enter a valid email address")]), authority: oneOf(C.authorities), is_emergency: checkbox }),
  resident_providers: z.object({ kind: oneOf(C.providerKinds), name: must("a name", 160), practice: maybe(160), phone: maybe(40), fax: maybe(40), email: z.union([z.literal("").transform(() => null), z.email("Enter a valid email address")]) }),
  diagnoses: z.object({ description: must("the diagnosis", 300), icd10: z.string().trim().toUpperCase().regex(/^([A-Z][0-9][0-9A-Z](\.[0-9A-Z]{1,4})?)?$/, "Use a code such as E11.9").transform((v) => v || null) }),
  allergies: z.object({ substance: must("what they are allergic to", 160), kind: oneOf(C.allergyKinds), severity: oneOf(C.severities), reaction: maybe() }),
};
export type ProfileList = keyof typeof profileItemSchemas;
export const incidentSchema = z.object({
  kind: oneOf(C.incidentKinds, "Choose what happened"), at: z.string().min(1, "Enter when it happened"), place: must("where it happened", 160), injury: oneOf(C.injuries, "Choose one"),
  description: must("what happened, in a sentence or two", 10000, 10), immediate_action: must("what you did right away", 5000, 3), witnesses: maybe(1000), treatment: maybe(5000),
});
export const noticeSchema = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("notified"), party: oneOf(C.parties), at: z.string(), method: oneOf(C.methods), person: maybe(160) }),
  z.object({ outcome: z.literal("not_needed"), party: oneOf(C.parties), reason: must("why it wasn’t needed", 500, 3) }),
], "Choose one");
export const reviewSchema = z.object({ investigation: maybe(10000), root_cause: maybe(5000), corrective_action: maybe(5000), corrective_owner: maybe(160), corrective_due: date("Due date") });
