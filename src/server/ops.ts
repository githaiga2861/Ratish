import "server-only";
import { z } from "zod";
import * as L from "@/lib/labels";
import { readDate } from "@/lib/csv";
import { sendEmail } from "@/lib/email";
import { env } from "@/lib/env";
import { notifyReviewers } from "@/lib/notify";
import type { requireWorkspace } from "@/lib/session";
import { fromLocal, type FormState } from "@/lib/util";

type Ctx = Awaited<ReturnType<typeof requireWorkspace>>;
type Out = Omit<FormState, "error"> & { error?: string | { code?: string; message: string } | null };
interface Op<S extends z.ZodType> { schema: S; lists?: string[]; run(v: z.infer<S>, c: Ctx): PromiseLike<Out> }
const op = <S extends z.ZodType>(schema: S, run: Op<S>["run"], lists?: string[]): Op<S> => ({ schema, run, lists });

// ---- field kinds
const id = z.uuid("Choose one"), optId = z.union([z.literal("").transform(() => null), z.uuid()]).optional().transform((v) => v ?? null);
const t = (label = "this", min = 1, max = 5000) => z.string(`Enter ${label}`).trim().min(min, min > 3 ? `Write a little more about ${label}` : `Enter ${label}`).max(max, "This is too long");
const o = (max = 5000) => z.string().trim().max(max, "This is too long").optional().transform((v) => v || null);
const on = z.string().optional().transform((v) => v === "on");
const day = z.string().transform((v, c) => { const d = readDate(v.trim()); if (!d || d < "1900-01-01") { c.addIssue({ code: "custom", message: "Enter a date" }); return z.NEVER; } return d; });
const optDay = z.string().optional().transform((v, c) => { if (!v) return null; const d = readDate(v); if (!d) { c.addIssue({ code: "custom", message: "Enter a date" }); return z.NEVER; } return d; });
const num = z.string().trim().regex(/^\d{1,7}(\.\d{1,3})?$/, "Enter a number").transform(Number);
const optNum = z.string().trim().optional().transform((v, c) => { if (!v) return null; if (!/^\d{1,7}(\.\d{1,3})?$/.test(v)) { c.addIssue({ code: "custom", message: "Enter a number" }); return z.NEVER; } return Number(v); });
const int = num.refine(Number.isInteger, "Use a whole number");
const money = z.string().trim().transform((v, c) => { const s = v.replace(/[$,\s]/g, ""); if (!/^\d{1,7}(\.\d{1,2})?$/.test(s) || Number(s) === 0) { c.addIssue({ code: "custom", message: "Enter an amount such as 125.50" }); return z.NEVER; } return Math.round(Number(s) * 100); });
const pick = <T extends Record<string, string>>(x: T) => z.enum(Object.keys(x) as [keyof T & string], "Choose one");
const picks = <T extends Record<string, string>>(x: T) => z.array(pick(x));
const tz = z.string();
const local = z.string().min(1, "Enter a date and time");
/** Reads date-and-time fields in the home's time zone. */
const utc = (v: string, zone: string): string => { const x = fromLocal(v, zone); if (!x) throw new Error("Bad time"); return x; };
const times = z.string().default("").transform((v) => [...new Set(v.split(/[,\s]+/).filter(Boolean).map((x) => x.padStart(5, "0")))].sort()).refine((v) => v.every((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x)), "Use times such as 08:00, 20:00");
const days = z.array(z.string().regex(/^[0-6]$/)).transform((v) => v.map(Number));

const insert = <S extends z.ZodType>(table: string, schema: S, lists?: string[]) => op(schema, async (v, { db, workspace }) => db.from(table).insert({ ...(v as object), organisation_id: workspace.organisation_id }).then(({ error }) => ({ error })), lists);
const update = <S extends z.ZodType<{ id: string }>>(table: string, schema: S, change: (v: z.infer<S>) => object, lists?: string[]) => op(schema, async (v, { db }) => {
  const { data, error } = await db.from(table).update(change(v)).eq("id", (v as { id: string }).id).select("id");
  return { error: error ?? (data.length ? null : "You don’t have permission to do this, or this workspace is read-only.") };
}, lists);
const rpc = <S extends z.ZodType>(fn: string, schema: S, args: (v: z.infer<S>, c: Ctx) => object, after?: (result: unknown, v: z.infer<S>, c: Ctx) => Out | Promise<Out>, lists?: string[]) => op(schema, async (v, c) => {
  const { data, error } = await c.db.rpc(fn, args(v, c));
  return error ? { error } : after ? after(data, v, c) : {};
}, lists);
const alertReviewers = (c: Ctx, facility: string) => notifyReviewers(c, facility);
const withId = z.object({ id });

export const ops = {
  // ---- care
  "assessment.add": op(z.looseObject({ resident_id: id, facility_id: id, kind: pick(L.assessmentKinds), risk: pick(L.risks), summary: t("a summary", 3), next_due: optDay }), async (v, { db, workspace }) => {
    const answers = Object.fromEntries(Object.entries(v).filter(([k, x]) => k.startsWith("q_") && typeof x === "string" && x).map(([k, x]) => [k.slice(2), String(x).slice(0, 1000)]));
    return db.from("assessments").insert({ organisation_id: workspace.organisation_id, resident_id: v.resident_id, kind: v.kind, risk: v.risk, summary: v.summary, next_due: v.next_due, answers }).then(({ error }) => ({ error }));
  }),
  "plan.revise": rpc("revise_care_plan", z.object({ resident_id: id }), (v) => ({ p_resident: v.resident_id }), () => ({ ok: "Draft ready." })),
  "plan.item": insert("care_plan_items", z.object({ plan_id: id, resident_id: id, section: pick(L.planSections), strengths: o(), need: t("the need", 3), goal: o(), intervention: t("what staff do", 3), provided_by: t("who provides it"), shifts: picks(L.shifts), weekdays: days }), ["shifts", "weekdays"]),
  "plan.item_remove": op(withId, async (v, { db }) => db.from("care_plan_items").delete().eq("id", v.id).then(({ error }) => ({ error }))),
  "plan.activate": rpc("activate_care_plan", z.object({ id, review: day }), (v) => ({ p_plan: v.id, p_review: v.review }), () => ({ ok: "The plan is in use, and its tasks are on each shift’s list." })),
  "sign": rpc("sign_record", z.object({ subject: z.enum(["care_plan", "document"]), id, name: t("the full name", 2, 160), role: pick(L.signerRoles).optional(), agree: z.literal("on", "Tick the box to sign") }), (v) => ({ p_subject: v.subject, p_id: v.id, p_name: v.name, p_role: v.role ?? "family" }), () => ({ ok: "Signed." })),
  "task.add": insert("tasks", z.object({ facility_id: id, resident_id: optId, title: t("a title", 2, 300), details: o(), kind: z.enum(["task", "reminder", "appointment", "meeting"]), repeat: z.enum(["once", "shift"]), due_on: optDay, due_time: o(5), shifts: picks(L.shifts), weekdays: days, needs_vitals: on })
    .superRefine((v, c) => { if (v.repeat === "once" && !v.due_on) c.addIssue({ code: "custom", path: ["due_on"], message: "Enter a date" }); if (v.repeat === "shift" && !v.shifts.length) c.addIssue({ code: "custom", path: ["shifts"], message: "Choose a shift" }); if (v.needs_vitals && !v.resident_id) c.addIssue({ code: "custom", path: ["needs_vitals"], message: "Choose a resident for a task that needs vitals" }); })
    .transform(({ repeat, ...v }) => (repeat === "once" ? { ...v, shifts: [], weekdays: [] } : { ...v, due_on: null })), ["shifts", "weekdays"]),
  "task.end": update("tasks", withId, () => ({ ended_at: new Date().toISOString() })),
  "task.done": rpc("complete_task", z.object({ id, on_date: day, shift: o(10), outcome: z.enum(["done", "not_done"]), reason: o(500) }), (v) => ({ p_task: v.id, p_date: v.on_date, p_shift: v.shift, p_outcome: v.outcome, p_reason: v.reason })),
  "doc.add": op(z.object({ resident_id: optId, membership_id: optId, facility_id: optId, replaces: optId, category: t("a category"), title: t("a title", 2, 200), expires_on: optDay, file: z.instanceof(File, { message: "Choose a file" }).refine((f) => f.size > 0, "Choose a file").refine((f) => f.size <= 3_000_000, "Use a file of 3 MB or smaller") }), async (v, { db, workspace }) => {
    const { error } = await db.rpc("add_document", { p_org: workspace.organisation_id, p_resident: v.resident_id, p_member: v.membership_id, p_facility: v.facility_id, p_category: v.category, p_title: v.title, p_file_name: v.file.name.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(-120), p_mime: v.file.type || "text/plain", p_base64: Buffer.from(await v.file.arrayBuffer()).toString("base64"), p_expires: v.expires_on, p_replaces: v.replaces });
    return { error: error?.code === "23514" && /violates/.test(error.message) ? "Use a PDF, JPG, PNG, WebP or text file." : error };
  }),
  "doc.remove": update("documents", withId, () => ({ removed_at: new Date().toISOString() })),
  "doc.share": update("documents", z.object({ id, shared_family: on, family_must_sign: on }), ({ shared_family, family_must_sign }) => ({ shared_family, family_must_sign: shared_family && family_must_sign })),
  "wound.add": insert("wounds", z.object({ resident_id: id, site: t("where it is", 2, 160), kind: pick(L.woundKinds), found_on: day })),
  "wound.check": op(z.object({ resident_id: id, facility_id: id, wound_id: id, length_mm: optNum, width_mm: optNum, depth_mm: optNum, drainage: o(300), notes: t("what you see", 3), worse: on }), async ({ facility_id, ...v }, c) => {
    const { error } = await c.db.from("wound_checks").insert({ ...v, organisation_id: c.workspace.organisation_id });
    if (!error && v.worse) await alertReviewers(c, facility_id);
    return { error, ok: v.worse ? "Saved. The nurse and administrator have an alert." : "Saved." };
  }),
  "wound.heal": update("wounds", z.object({ id, healed_on: day }), ({ healed_on }) => ({ healed_on })),
  "behavior.add": op(z.object({ resident_id: id, tz, at: local, before_it: t("what came before"), behavior: t("the behavior"), response: t("what staff did"), result: t("the result") }), async ({ at, tz: zone, ...v }, { db, workspace }) => db.from("behavior_logs").insert({ ...v, occurred_at: utc(at, zone), organisation_id: workspace.organisation_id }).then(({ error }) => ({ error }))),

  // ---- medications
  "order.add": insert("medication_orders", z.object({ resident_id: id, replaces_id: optId, drug: t("the drug", 2, 200), strength: t("the strength", 1, 100), form: t("the form", 1, 100), route: t("the route", 1, 100), dose: t("the dose", 1, 200), dose_quantity: num, kind: z.enum(["scheduled", "prn"]), times, weekdays: days,
    prn_reason: o(300), prn_max_24h: optNum, prn_min_hours: optNum, indication: t("what it is for", 2, 300), instructions: o(2000), prescriber: t("the prescriber", 2, 200), help_level: pick(L.helpLevels), delegation_task: pick(L.delegationTasks).optional(), vital_key: o(40), controlled: on, on_hand: optNum, refill_at: optNum, start_on: day, stop_on: optDay, allergy_override: o(1000), duplicate_override: o(1000) })
    .superRefine((v, c) => { const bad = (path: string, message: string) => c.addIssue({ code: "custom", path: [path], message });
      if (v.kind === "scheduled" && !v.times.length) bad("times", "Enter at least one time"); if (v.dose_quantity <= 0) bad("dose_quantity", "Enter how many units each dose uses");
      if (v.kind === "prn") { if (!v.prn_reason) bad("prn_reason", "Say when it may be given"); if (!v.prn_max_24h || !Number.isInteger(v.prn_max_24h)) bad("prn_max_24h", "Enter the limit"); if (v.prn_min_hours === null) bad("prn_min_hours", "Enter the hours"); }
      if (v.controlled && v.on_hand === null) bad("on_hand", "A controlled drug needs a starting count"); if (v.stop_on && v.stop_on < v.start_on) bad("stop_on", "This is before the start"); })
    .transform(({ kind, ...v }) => ({ ...v, prn: kind === "prn", times: kind === "prn" ? [] : v.times, weekdays: kind === "prn" ? [] : v.weekdays, ...(kind === "scheduled" && { prn_reason: null, prn_max_24h: null, prn_min_hours: null }), delegation_task: v.help_level === "administer" ? v.delegation_task ?? "other" : null })), ["weekdays"]),
  "order.verify": rpc("verify_order", withId, (v) => ({ p_order: v.id }), () => ({ ok: "Verified. It is now on the med pass." })),
  "order.stop": rpc("stop_order", z.object({ id, reason: t("a reason", 3, 500) }), (v) => ({ p_order: v.id, p_reason: v.reason })),
  "dose.chart": rpc("chart_dose", z.object({ id, facility_id: id, scheduled_at: o(40), outcome: pick(L.doseOutcomes), reason: o(1000), checked: on }), (v) => ({ p_order: v.id, p_scheduled: v.scheduled_at, p_outcome: v.outcome, p_reason: v.reason, p_checked: v.checked }), async (_, v, c) => { if (["refused", "held", "not_available"].includes(v.outcome)) await alertReviewers(c, v.facility_id); return { ok: "Charted." }; }),
  "dose.follow": rpc("follow_up_dose", z.object({ id, helped: z.enum(["yes", "no"], "Choose one"), text: t("how it worked", 3, 1000) }), (v) => ({ p_record: v.id, p_helped: v.helped === "yes", p_text: v.text })),
  "dose.void": rpc("void_dose", z.object({ id, reason: t("a reason", 3, 500) }), (v) => ({ p_record: v.id, p_reason: v.reason })),
  "stock.record": rpc("record_stock", z.object({ id, kind: pick(L.stockKinds), quantity: num, reason: o(500) }), (v) => ({ p_order: v.id, p_kind: v.kind, p_quantity: v.quantity, p_reason: v.reason }), () => ({ ok: "Saved. If this is a controlled drug, a second person now needs to confirm it from their own account." })),
  "stock.witness": rpc("witness_stock", withId, (v) => ({ p_move: v.id }), () => ({ ok: "Confirmed." })),
  "refill.add": insert("refill_requests", z.object({ resident_id: id, order_id: id, note: o(500) })),
  "refill.cancel": update("refill_requests", withId, () => ({ status: "canceled", closed_at: new Date().toISOString() })),
  "reconcile.add": insert("med_reconciliations", z.object({ resident_id: id, trigger: pick(L.reconcileTriggers), compared_with: t("what you compared", 2, 300), findings: t("what you found", 3) })),
  "delegation.add": rpc("create_delegation", z.object({ resident_id: id, membership_id: id, task: pick(L.delegationAll), instructions: t("the instructions", 10), assessment: t("your assessment", 10), consent_by: t("who consented", 2, 160), consent_on: day, core_training_on: day, diabetes_training_on: optDay, competency_on: day, next_visit: day }),
    (v) => ({ p_resident: v.resident_id, p_member: v.membership_id, p_task: v.task, p_instructions: v.instructions, p_assessment: v.assessment, p_consent_by: v.consent_by, p_consent_on: v.consent_on, p_core: v.core_training_on, p_diabetes: v.diabetes_training_on, p_competency: v.competency_on, p_next: v.next_visit }), () => ({ ok: "Delegated. The caregiver can chart this task now." })),
  "delegation.visit": rpc("record_delegation_visit", z.object({ id, visited_on: day, findings: t("what you found", 3), next_visit: day }), (v) => ({ p_delegation: v.id, p_on: v.visited_on, p_findings: v.findings, p_next: v.next_visit })),
  "delegation.rescind": rpc("rescind_delegation", z.object({ id, reason: t("a reason", 3, 1000) }), (v) => ({ p_delegation: v.id, p_reason: v.reason }), () => ({ ok: "Rescinded. The caregiver can no longer chart this task." })),
  "org.meds": op(z.object({ minutes: int }), async (v, { db, workspace }) => db.from("organisations").update({ med_window_minutes: v.minutes }).eq("id", workspace.organisation_id).then(({ error }) => ({ error }))),

  // ---- team
  "credential.add": insert("credentials", z.object({ membership_id: id, kind: t("the credential", 2, 160), number: o(80), issued_on: optDay, expires_on: optDay, blocks_work: on })),
  "credential.remove": update("credentials", withId, () => ({ removed_at: new Date().toISOString() })),
  "policy.add": insert("policies", z.object({ title: t("a title", 3, 200), body: t("the policy", 10, 50000) })),
  "policy.retire": update("policies", withId, () => ({ retired_at: new Date().toISOString() })),
  "policy.ack": op(z.object({ policy_id: id }), async (v, { db, workspace, session }) => { const { data: m } = await db.from("memberships").select("id").eq("organisation_id", workspace.organisation_id).eq("user_id", session.user.id).single<{ id: string }>(); return db.from("policy_acks").insert({ organisation_id: workspace.organisation_id, policy_id: v.policy_id, membership_id: m?.id }).then(({ error }) => ({ error })); }),
  "shift.save": op(z.object({ id: optId, facility_id: id, membership_id: optId, tz, from: local, to: local, weeks: int.optional(), note: o(300) }).refine((v) => v.to > v.from, { path: ["to"], message: "The end must be after the start" }), async (v, { db }) => {
    const warnings = new Set<string>(); let made = 0;
    for (let w = 0; w < (v.id ? 1 : Math.min(Math.max(v.weeks ?? 1, 1), 12)); w++) {
      const move = (x: string) => { const d = new Date(`${x}:00Z`); d.setUTCDate(d.getUTCDate() + 7 * w); return utc(d.toISOString().slice(0, 16), v.tz); };
      const { data, error } = await db.rpc("save_shift", { p_id: v.id, p_facility: v.facility_id, p_member: v.membership_id, p_from: move(v.from), p_to: move(v.to), p_note: v.note });
      if (error) return { error: made ? `${made} saved, then stopped at week ${w + 1}: ${error.message}.` : error };
      made++; for (const x of data as string[]) warnings.add(x);
    }
    return { ok: `Saved${made > 1 ? ` for ${made} weeks` : ""}.${warnings.size ? ` Check: ${[...warnings].join(". ")}.` : ""}` };
  }),
  "shift.action": rpc("shift_action", z.object({ id, action: z.enum(["publish", "cancel", "ask", "approve", "decline"]) }), (v) => ({ p_id: v.id, p_action: v.action })),
  "shift.publish": rpc("publish_shifts", z.object({ facility_id: id, from: t(), to: t() }), (v) => ({ p_facility: v.facility_id, p_from: v.from, p_to: v.to }), (n) => ({ ok: n ? `${n} published.` : "Everything here is already published." })),
  "timeoff.add": insert("time_off", z.object({ membership_id: id, from_on: day, to_on: day, reason: o(300) }).refine((v) => v.to_on >= v.from_on, { path: ["to_on"], message: "This is before the first day" })),
  "timeoff.decide": rpc("decide_time_off", z.object({ id, approve: z.enum(["yes", "no"]) }), (v) => ({ p_id: v.id, p_approve: v.approve === "yes" })),
  "clock": rpc("clock", z.object({ facility_id: id }), (v, c) => ({ p_org: c.workspace.organisation_id, p_facility: v.facility_id }), (x) => ({ ok: x === "in" ? "You’re clocked in." : "You’re clocked out." })),
  "time.review": rpc("review_time", z.object({ id, tz, in: local, out: local, reason: o(300) }), (v) => ({ p_id: v.id, p_in: utc(v.in, v.tz), p_out: utc(v.out, v.tz), p_reason: v.reason }), () => ({ ok: "Approved." })),
  "handover.sign": rpc("sign_handover", z.object({ facility_id: id, note: o(3000) }), (v) => ({ p_facility: v.facility_id, p_note: v.note }), () => ({ ok: "Signed. The next shift can receive it now." })),
  "handover.receive": rpc("receive_handover", withId, (v) => ({ p_id: v.id })),

  // ---- money
  "rate.add": insert("rates", z.object({ resident_id: id, payer_type: pick(L.payerTypes), payer_name: t("the payer", 2, 160), label: t("a label", 2, 120), basis: pick(L.rateBases), cents: money, bill_when_away: on, from_on: day, to_on: optDay })),
  "rate.end": update("rates", z.object({ id, to_on: day }), ({ to_on }) => ({ to_on })),
  "invoices.create": rpc("create_invoices", z.object({ month: z.string().regex(/^\d{4}-\d{2}$/, "Choose a month") }), (v, c) => ({ p_org: c.workspace.organisation_id, p_month: `${v.month}-01` }), (n) => ({ ok: n ? `${n} drafts created. Check each one before you send it.` : "Nothing new to bill for that month." })),
  "invoice.send": rpc("invoice_action", withId, (v) => ({ p_id: v.id, p_action: "send" }), () => ({ ok: "Marked as sent. Family members with access to invoices can see it." })),
  "invoice.void": rpc("invoice_action", z.object({ id, reason: t("a reason", 3, 300) }), (v) => ({ p_id: v.id, p_action: "void", p_reason: v.reason })),
  "payment.add": rpc("record_payment", z.object({ id, cents: money, method: pick(L.payMethods), reference: o(120), received_on: day }), (v) => ({ p_invoice: v.id, p_cents: v.cents, p_method: v.method, p_reference: v.reference, p_on: v.received_on }), (n) => ({ ok: `Recorded. Receipt ${n}.` })),
  "payment.void": rpc("void_payment", z.object({ id, reason: t("a reason", 3, 300) }), (v) => ({ p_id: v.id, p_reason: v.reason })),
  "funds.move": rpc("move_funds", z.object({ resident_id: id, kind: z.enum(["deposit", "withdrawal"]), cents: money, on_date: day, purpose: t("what it was for", 3, 300), signed_by: t("who signed", 2, 160) }), (v) => ({ p_resident: v.resident_id, p_kind: v.kind, p_cents: v.cents, p_on: v.on_date, p_purpose: v.purpose, p_signed_by: v.signed_by }), (n) => ({ ok: `Recorded. Receipt ${n}.` })),
  "org.prefix": op(z.object({ prefix: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,6}$/, "Use 2 to 6 letters or numbers") }), async (v, { db, workspace }) => db.from("organisations").update({ receipt_prefix: v.prefix }).eq("id", workspace.organisation_id).then(({ error }) => ({ error }))),

  // ---- compliance, intake, family
  "drill.add": op(z.object({ facility_id: id, tz, kind: z.enum(["partial", "full"]), at: local, minutes: num, led_by: t("who led it", 2, 160), residents_present: t("which residents took part", 2), staff_present: t("which staff took part", 2), notes: o() }), async ({ at, tz: zone, minutes, ...v }, { db, workspace }) => db.from("drills").insert({ ...v, held_at: utc(at, zone), seconds: Math.max(1, Math.round(minutes * 60)), organisation_id: workspace.organisation_id }).then(({ error }) => ({ error }))),
  "action.add": insert("action_plans", z.object({ facility_id: id, issue: t("the issue", 5), plan: t("the plan", 5), owner: t("who will do it", 2, 160), due_on: day })),
  "action.close": update("action_plans", z.object({ id, evidence: t("what was done", 5) }), ({ evidence }) => ({ evidence, closed_on: new Date().toISOString().slice(0, 10) })),
  "inquiry.add": insert("inquiries", z.object({ facility_id: id, person_name: t("who needs care", 2, 160), contact_name: t("who to call", 2, 160), phone: o(40), email: o(254), source: pick(L.inquirySources), notes: o() }).refine((v) => v.phone || v.email, { path: ["phone"], message: "Enter a phone number or an email" })),
  "inquiry.update": op(z.object({ id, tz, stage: z.enum(["new", "tour", "assessment", "offer", "lost"]), tour_at: o(20), notes: o(), lost_reason: o(300) }).refine((v) => v.stage !== "lost" || v.lost_reason, { path: ["lost_reason"], message: "Give a reason" }), async (v, { db }) => db.from("inquiries").update({ stage: v.stage, tour_at: v.tour_at ? utc(v.tour_at, v.tz) : null, notes: v.notes, lost_reason: v.stage === "lost" ? v.lost_reason : null }).eq("id", v.id).then(({ error }) => ({ error }))),
  "inquiry.admit": rpc("admit_inquiry", z.object({ id, first: t("a first name", 1, 80), last: t("a last name", 1, 80) }), (v) => ({ p_id: v.id, p_first: v.first, p_last: v.last }), (x) => ({ redirectTo: `/app/residents/${x}/profile` })),
  "facility.public": update("facilities", z.object({ id, slug: z.string().trim().toLowerCase().regex(/^([a-z0-9]+(-[a-z0-9]+)*)?$/, "Use letters, numbers and dashes").max(60).refine((v) => v === "" || v.length >= 3, "Use at least 3 characters"), intro: o(1500), phone: o(40), beds_open: on }), (v) => ({ public_slug: v.slug || null, public_intro: v.intro, public_phone: v.phone, beds_open: v.beds_open })),
  "family.invite": rpc("invite_family", z.object({ resident_id: id, email: z.email("Enter a valid email address"), relationship: t("the relationship", 2, 80), categories: picks(L.familyCategories).min(1, "Choose at least one"), consent_by: t("who gave permission", 2, 160) }), (v) => ({ p_resident: v.resident_id, p_email: v.email, p_relationship: v.relationship, p_categories: v.categories, p_consent_by: v.consent_by }), async (token, v, c) => {
    if (!token) return { ok: "Access added. They can sign in as usual." };
    const url = `${env().APP_URL}/invite?token=${token}`;
    const sent = await sendEmail(v.email, `${c.workspace.organisation_name} invited you to CareSync`, [`${c.workspace.organisation_name} would like to share updates with you.`, "This link is for you only. It works for 7 days."], { label: "Accept invitation", url });
    return sent ? { ok: `Invitation sent to ${v.email}.` } : { ok: "Invitation created. Email isn’t set up yet, so send this link yourself.", links: [{ label: v.email, url }] };
  }, ["categories"]),
  "family.change": update("family_access", z.object({ id, categories: picks(L.familyCategories).min(1, "Choose at least one, or end the access") }), ({ categories }) => ({ categories }), ["categories"]),
  "family.end": update("family_access", withId, () => ({ ended_at: new Date().toISOString() })),
  "update.add": insert("family_updates", z.object({ resident_id: id, body: t("an update", 3) })),
  "message.send": insert("messages", z.object({ facility_id: id, resident_id: optId, urgent: on, body: t("a message", 1, 4000) })),

  "form.add": op(z.object({ title: t("a title", 3, 200), about: z.enum(["resident", "facility"]), questions: z.string().transform((v, c) => { try { return z.array(z.object({ label: z.string().trim().min(1).max(300), type: pick(L.answerTypes), required: z.boolean(), choices: z.string().max(1000).default("") })).min(1).max(60).parse(JSON.parse(v)); } catch { c.addIssue({ code: "custom", message: "Give every question some text" }); return z.NEVER; } }) })
    .superRefine((v, c) => { if (new Set(v.questions.map((q) => q.label.toLowerCase())).size !== v.questions.length) c.addIssue({ code: "custom", path: ["questions"], message: "Two questions have the same text" }); if (v.questions.some((q) => q.type === "select" && q.choices.split(",").filter((x) => x.trim()).length < 2)) c.addIssue({ code: "custom", path: ["questions"], message: "A list needs at least two choices, separated by commas" }); }),
    async (v, { db, workspace }) => db.from("form_templates").insert({ organisation_id: workspace.organisation_id, title: v.title, about: v.about, fields: v.questions }).then(({ error }) => ({ error, redirectTo: error ? undefined : "/app/forms" }))),
  "form.retire": update("form_templates", withId, () => ({ retired_at: new Date().toISOString() })),
  "form.fill": op(z.looseObject({ template_id: id, facility_id: id, resident_id: optId, signer_name: t("your name", 2, 160) }), async (v, { db, workspace }) => {
    const { data: f } = await db.from("form_templates").select("about, fields").eq("id", v.template_id).maybeSingle<{ about: string; fields: { label: string; type: string; required: boolean }[] }>();
    if (!f) return { error: "This form is no longer available." };
    if (f.about === "resident" && !v.resident_id) return { fields: { resident_id: "Choose a resident" } };
    const fields: Record<string, string> = {}, answers = f.fields.map((q, i) => { const a = v[`a_${i}`], x = typeof a === "string" ? a.trim().slice(0, 5000) : ""; if (q.required && !x) fields[`a_${i}`] = "Answer this question"; return { question: q.label, answer: q.type === "check" ? (x ? "Yes" : "No") : x }; });
    if (Object.keys(fields).length) return { fields };
    return db.from("form_entries").insert({ organisation_id: workspace.organisation_id, template_id: v.template_id, facility_id: v.facility_id, resident_id: f.about === "resident" ? v.resident_id : null, answers, signer_name: v.signer_name }).then(({ error }) => ({ error }));
  }),

  // ---- home visits
  "visit.add": op(z.object({ resident_id: id, membership_id: id, service: t("the service", 2, 160), from: local, to: local }).refine((v) => v.to > v.from, { path: ["to"], message: "The end must be after the start" }), async (v, { db, workspace }) => {
    const { data: r } = await db.from("residents").select("facility_id").eq("id", v.resident_id).single<{ facility_id: string }>();
    const { data: f } = await db.from("facilities").select("timezone").eq("id", r?.facility_id ?? "").single<{ timezone: string }>();
    if (!r || !f) return { error: "Reload the page and try again." };
    return db.from("visits").insert({ organisation_id: workspace.organisation_id, facility_id: r.facility_id, resident_id: v.resident_id, membership_id: v.membership_id, service: v.service, starts_at: utc(v.from, f.timezone), ends_at: utc(v.to, f.timezone) }).then(({ error }) => ({ error }));
  }),
  "visit.cancel": update("visits", withId, () => ({ canceled_at: new Date().toISOString() })),
  "visit.check": rpc("visit_check", z.object({ id, lat: o(20), lng: o(20), notes: o(3000) }), (v) => ({ p_id: v.id, p_lat: v.lat && Number(v.lat), p_lng: v.lng && Number(v.lng), p_notes: v.notes }), (x) => ({ ok: x === "in" ? "Visit started." : "Visit finished." })),
  "visit.approve": rpc("approve_visit", z.object({ id, tz, in: o(20), out: o(20), reason: o(500) }), (v) => ({ p_id: v.id, p_reason: v.reason, p_in: v.in && utc(v.in, v.tz), p_out: v.out && utc(v.out, v.tz) }), () => ({ ok: "Approved." })),
};
export type OpName = keyof typeof ops;
