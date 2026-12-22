"use server";
import { z } from "zod";
import { notifyReviewers } from "@/lib/notify";
import { amendSchema, fieldErrors, incidentSchema, noteSchema, noticeSchema, profileItemSchemas, residentProfileSchema, reviewSchema } from "@/lib/schemas";
import { requireWorkspace } from "@/lib/session";
import { friendlyError, fromLocal, type FormState } from "@/lib/util";

const RELOAD: FormState = { error: "Reload the page and try again." };
const uuid = (v: FormDataEntryValue | null) => z.uuid().safeParse(v).data;

/** The resident as this person is allowed to see them, with the home's time zone. */
async function find(data: FormData) {
  const ctx = await requireWorkspace();
  const id = uuid(data.get("resident_id"));
  if (!id) return null;
  const { data: r } = await ctx.db.from("residents").select("id, facility_id").eq("id", id).eq("organisation_id", ctx.workspace.organisation_id).maybeSingle<{ id: string; facility_id: string }>();
  return r && { ...ctx, resident: r, timezone: await zone(ctx, r.facility_id) };
}
async function zone(ctx: Awaited<ReturnType<typeof requireWorkspace>>, facility: string): Promise<string> {
  const { data } = await ctx.db.from("facilities").select("timezone").eq("id", facility).single<{ timezone: string }>();
  if (!data) throw new Error("Facility not found"); // never guess a time zone for a clinical record
  return data.timezone;
}
/** An empty time means now. */
const when = (value: string, tz: string) => (value ? fromLocal(value, tz) : new Date().toISOString());

export async function addNote(data: FormData): Promise<FormState> {
  const input = noteSchema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const ctx = await find(data);
  if (!ctx) return RELOAD;
  const key = uuid(data.get("client_key")), written = z.iso.datetime().safeParse(data.get("written_at")).data; // set only for a note that waited on a device
  const at = !input.data.at && key && written && Date.parse(written) <= Date.now() ? written : when(input.data.at, ctx.timezone);
  if (!at) return { fields: { at: "Enter a date and time" } };
  const { error } = await ctx.db.from("progress_notes").insert({ ...(key && { client_key: key }), organisation_id: ctx.workspace.organisation_id, resident_id: ctx.resident.id, occurred_at: at, flag: input.data.flag, body: input.data.body });
  if (key && error?.code === "23505") return { ok: "Note signed." }; // already saved the first time
  if (error) return { error: friendlyError(error) };
  if (input.data.flag === "critical") await notifyReviewers(ctx, ctx.resident.facility_id);
  return { ok: input.data.flag === "critical" ? "Note signed. The nurse and administrator have an alert." : "Note signed." };
}

export async function amendNote(data: FormData): Promise<FormState> {
  const input = amendSchema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const ctx = await find(data), note = uuid(data.get("note_id"));
  if (!ctx || !note) return RELOAD;
  const { error } = await ctx.db.from("progress_notes").insert({ organisation_id: ctx.workspace.organisation_id, resident_id: ctx.resident.id, flag: input.data.flag, body: input.data.body, amends_id: note, amendment_reason: input.data.reason });
  if (error) return { error: friendlyError(error) };
  if (input.data.flag === "critical") await notifyReviewers(ctx, ctx.resident.facility_id);
  return { ok: "Amendment signed. The original stays visible." };
}

export async function recordVitals(data: FormData): Promise<FormState> {
  const readings: Record<string, number> = {}, bad: Record<string, string> = {};
  for (const [k, v] of data) {
    if (!k.startsWith("v_") || String(v).trim() === "") continue;
    const text = String(v).trim();
    if (/^\d{1,6}(\.\d{1,2})?$/.test(text)) readings[k.slice(2)] = Number(text);
    else bad[k] = "Enter a number";
  }
  if (Object.keys(bad).length) return { fields: bad };
  if (!Object.keys(readings).length) return { error: "Enter at least one reading." };
  const ctx = await find(data);
  if (!ctx) return RELOAD;
  const at = when(String(data.get("at") ?? ""), ctx.timezone);
  if (!at) return { fields: { at: "Enter a date and time" } };
  const { data: alerts, error } = await ctx.db.rpc("record_vitals", { p_resident: ctx.resident.id, p_taken_at: at, p_readings: readings, p_note: String(data.get("note") ?? "").slice(0, 1000) });
  if (error) return { error: friendlyError(error) };
  const out = alerts as string[];
  if (!out.length) return { ok: "Vitals saved." };
  await notifyReviewers(ctx, ctx.resident.facility_id);
  return { ok: `Vitals saved. Outside the limits, so the nurse and administrator have an alert: ${out.join(". ")}.` };
}
export async function voidVitals(data: FormData): Promise<FormState> {
  const { db } = await requireWorkspace();
  const reason = String(data.get("reason") ?? "").trim();
  if (reason.length < 3) return { fields: { reason: "Give a reason" } };
  const { error } = await db.rpc("void_vitals", { p_set: uuid(data.get("set_id")), p_reason: reason });
  return error ? { error: friendlyError(error) } : { ok: "Marked as a mistake. The readings stay in the record, struck out." };
}
export async function setLimit(data: FormData): Promise<FormState> {
  const read = (k: string) => { const v = String(data.get(k) ?? "").trim(); return v === "" ? null : /^\d{1,5}(\.\d{1,2})?$/.test(v) ? Number(v) : NaN; };
  const low = read("low"), high = read("high");
  if (Number.isNaN(low)) return { fields: { low: "Enter a number" } };
  if (Number.isNaN(high)) return { fields: { high: "Enter a number" } };
  const { db } = await requireWorkspace();
  const { error } = await db.rpc("set_vital_limit", { p_resident: uuid(data.get("resident_id")), p_key: String(data.get("key")), p_low: low, p_high: high });
  return error ? { error: friendlyError(error) } : { ok: "Limits saved. They apply to new readings." };
}

export async function saveResident(data: FormData): Promise<FormState> {
  const input = residentProfileSchema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  return change(data, input.data);
}
export async function changeStatus(data: FormData): Promise<FormState> {
  const status = z.enum(["pre_admission", "active", "hospital", "leave_of_absence", "discharged", "deceased"]).safeParse(data.get("status"));
  return status.success ? change(data, { status: status.data }) : { fields: { status: "Choose a status" } };
}
export async function setNoKnownAllergies(data: FormData): Promise<FormState> {
  return change(data, { no_known_allergies: true });
}
async function change(data: FormData, values: object): Promise<FormState> {
  const ctx = await find(data);
  if (!ctx) return RELOAD;
  const { data: rows, error } = await ctx.db.from("residents").update(values).eq("id", ctx.resident.id).select("id");
  if (error) return { error: friendlyError(error) };
  return rows.length ? { ok: "Saved." } : { error: "You don’t have permission to change this record, or this workspace is read-only." };
}

const list = z.enum(["resident_contacts", "resident_providers", "diagnoses", "allergies"]);
export async function addProfileItem(data: FormData): Promise<FormState> {
  const table = list.safeParse(data.get("list"));
  if (!table.success) return RELOAD;
  const input = profileItemSchemas[table.data].safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const ctx = await find(data);
  if (!ctx) return RELOAD;
  const { error } = await ctx.db.from(table.data).insert({ ...input.data, resident_id: ctx.resident.id, organisation_id: ctx.workspace.organisation_id });
  return error ? { error: friendlyError(error) } : { ok: "Added." };
}
export async function removeProfileItem(data: FormData): Promise<FormState> {
  const table = list.safeParse(data.get("list")), id = uuid(data.get("id"));
  if (!table.success || !id) return RELOAD;
  const { db } = await requireWorkspace();
  const { data: rows, error } = await db.from(table.data).update({ removed_at: new Date().toISOString() }).eq("id", id).select("id");
  if (error) return { error: friendlyError(error) };
  return rows.length ? { ok: "Removed. The audit log keeps a copy." } : { error: "You don’t have permission to change this record, or it is closed." };
}

export async function reportIncident(data: FormData): Promise<FormState> {
  const input = incidentSchema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const ctx = await requireWorkspace();
  const about = data.get("resident_id") ? await find(data) : null;
  if (data.get("resident_id") && !about) return RELOAD;
  const facility = about?.resident.facility_id ?? uuid(data.get("facility_id"));
  if (!facility) return { fields: { facility_id: "Choose a facility" } };
  const { at: local, ...values } = input.data;
  const at = fromLocal(local, about?.timezone ?? (await zone(ctx, facility)));
  if (!at) return { fields: { at: "Enter a date and time" } };
  const { data: row, error } = await ctx.db.from("incidents").insert({ ...values, occurred_at: at, facility_id: facility, resident_id: about?.resident.id ?? null, organisation_id: ctx.workspace.organisation_id }).select("id").single<{ id: string }>();
  if (error) return { error: friendlyError(error) };
  await notifyReviewers(ctx, facility);
  return { redirectTo: `/app/incidents/${row.id}?new=1` };
}
export async function addNotice(data: FormData): Promise<FormState> {
  const input = noticeSchema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const ctx = await requireWorkspace(), id = uuid(data.get("incident_id"));
  const { data: i } = await ctx.db.from("incidents").select("id, facility_id").eq("id", id ?? "00000000-0000-0000-0000-000000000000").maybeSingle<{ id: string; facility_id: string }>();
  if (!i) return RELOAD;
  const { at, ...values } = { at: undefined, ...input.data };
  const notified_at = at === undefined ? null : when(at, await zone(ctx, i.facility_id));
  if (at && !notified_at) return { fields: { at: "Enter a date and time" } };
  const { error } = await ctx.db.from("incident_notices").insert({ ...values, notified_at, incident_id: i.id, organisation_id: ctx.workspace.organisation_id });
  return error ? { error: friendlyError(error) } : { ok: "Recorded." };
}
export async function saveReview(data: FormData): Promise<FormState> {
  const input = reviewSchema.safeParse(Object.fromEntries(data)), id = uuid(data.get("incident_id"));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const { db } = await requireWorkspace();
  const { data: rows, error } = await db.from("incidents").update(input.data).eq("id", id ?? "").select("id");
  if (error) return { error: friendlyError(error) };
  return rows.length ? { ok: "Saved." } : { error: "You don’t have permission to do this." };
}
export async function closeIncident(data: FormData): Promise<FormState> {
  const { error } = await (await requireWorkspace()).db.rpc("close_incident", { p_id: uuid(data.get("incident_id")) });
  return error ? { error: friendlyError(error) } : { ok: "Incident closed and signed." };
}
export async function acknowledgeAlert(data: FormData): Promise<FormState> {
  const { error } = await (await requireWorkspace()).db.rpc("acknowledge_alert", { p_id: uuid(data.get("id")) });
  return error ? { error: friendlyError(error) } : { ok: "Acknowledged." };
}
export async function resolveAlert(data: FormData): Promise<FormState> {
  const text = String(data.get("follow_up") ?? "").trim();
  if (text.length < 3) return { fields: { follow_up: "Write what was done" } };
  const { error } = await (await requireWorkspace()).db.rpc("resolve_alert", { p_id: uuid(data.get("id")), p_follow_up: text });
  return error ? { error: friendlyError(error) } : { ok: "Follow-up saved." };
}
