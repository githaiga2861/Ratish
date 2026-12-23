"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { csvRecords } from "@/lib/csv";
import { sendEmail } from "@/lib/email";
import { env, paddleEnv } from "@/lib/env";
import { inviteRoles } from "@/lib/options";
import { checkoutReference, portalLink, priceId } from "@/lib/paddle";
import { facilitySchema, fieldErrors, hoursSchema, inviteSchema, profileSchema, residentSchema, rulesSchema } from "@/lib/schemas";
import { requireWorkspace, WORKSPACE_COOKIE } from "@/lib/session";
import { cookieOptions } from "@/lib/supabase/cookies";
import { friendlyError, safePath, type FormState } from "@/lib/util";
import { plans } from "@/content/plans";

export async function switchWorkspace(id: string): Promise<void> {
  // Only a preference. requireWorkspace() ignores it unless the person belongs to that organisation.
  (await cookies()).set(WORKSPACE_COOKIE, z.uuid().parse(id), cookieOptions);
}

export async function addFacility(data: FormData): Promise<FormState> {
  const input = facilitySchema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const { db, workspace } = await requireWorkspace();
  const { error } = await db.from("facilities").insert({ ...input.data, organisation_id: workspace.organisation_id });
  return error ? { error: friendlyError(error) } : data.get("next") ? { redirectTo: safePath(data.get("next")) } : { ok: `${input.data.name} was added.` };
}

export async function setMemberStatus(data: FormData): Promise<FormState> {
  const input = z.object({ id: z.uuid(), status: z.enum(["active", "deactivated"]) }).safeParse(Object.fromEntries(data));
  if (!input.success) return { error: "Reload the page and try again." };
  const { db, workspace } = await requireWorkspace();
  const { data: rows, error } = await db.from("memberships").update({ status: input.data.status })
    .eq("id", input.data.id).eq("organisation_id", workspace.organisation_id).select("id");
  if (error) return { error: friendlyError(error) };
  if (!rows.length) return { error: "You don’t have permission to do this." };
  return { ok: input.data.status === "active" ? "Access restored." : "Access removed. Their records are kept." };
}

type Ctx = Awaited<ReturnType<typeof requireWorkspace>>;

export async function saveProfile(data: FormData): Promise<FormState> {
  const input = profileSchema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  return updateOrg(input.data, data);
}

async function updateOrg(values: Record<string, unknown>, data?: FormData): Promise<FormState> {
  const { db, workspace } = await requireWorkspace();
  const { data: rows, error } = await db.from("organisations").update(values).eq("id", workspace.organisation_id).select("id");
  if (error) return { error: friendlyError(error) };
  if (!rows.length) return { error: "You don’t have permission to do this, or this workspace is read-only." };
  return data?.get("next") ? { redirectTo: safePath(data.get("next")) } : { ok: "Saved." };
}

/** A person's access ends at the end of the chosen day, in the organization's time zone. */
async function endOfDay(ctx: Ctx, day: string): Promise<string> {
  const { data } = await ctx.db.from("organisations").select("timezone").eq("id", ctx.workspace.organisation_id).single<{ timezone: string }>();
  const guess = new Date(`${day}T23:59:59Z`);
  const shown = new Date(`${new Intl.DateTimeFormat("sv-SE", { timeZone: data?.timezone ?? "America/Los_Angeles", dateStyle: "short", timeStyle: "medium" }).format(guess).replace(" ", "T")}Z`);
  return new Date(guess.getTime() + (guess.getTime() - shown.getTime())).toISOString();
}

type Invite = { email: string; role: keyof typeof inviteRoles; all: boolean; facilities: string[]; until: string | null };
async function sendInvite(ctx: Ctx, i: Invite): Promise<{ error: string } | { sent: boolean; url: string }> {
  const { data: token, error } = await ctx.db.rpc("create_invitation", { p_org: ctx.workspace.organisation_id, p_email: i.email, p_role_key: i.role, p_all_facilities: i.all, p_facility_ids: i.facilities, p_access_expires_at: i.until });
  if (error) return { error: friendlyError(error) };
  const url = `${env().APP_URL}/invite?token=${token}`;
  const sent = await sendEmail(i.email, `Join ${ctx.workspace.organisation_name} on CareSync`, [`${ctx.workspace.organisation_name} has invited you to CareSync as ${inviteRoles[i.role]}.`, "This link is for you only. It works for 7 days."], { label: "Accept invitation", url });
  return { sent, url };
}

export async function invitePerson(data: FormData): Promise<FormState> {
  const input = inviteSchema.safeParse({ email: data.get("email"), role: data.get("role"), access_until: data.get("access_until") ?? "" });
  if (!input.success) return { fields: fieldErrors(input.error) };
  const facilities = data.getAll("facility").map(String), all = data.get("all") === "on";
  if (!all && facilities.length === 0) return { fields: { facility: "Choose at least one facility" } };
  const ctx = await requireWorkspace();
  const until = input.data.access_until && (await endOfDay(ctx, input.data.access_until));
  if (until && until <= new Date().toISOString()) return { fields: { access_until: "Choose a day that hasn’t passed" } };
  const r = await sendInvite(ctx, { email: input.data.email, role: input.data.role, all, facilities, until });
  if ("error" in r) return { error: r.error };
  return r.sent ? { ok: `Invitation sent to ${input.data.email}.` } : { ok: "Invitation created. Email isn’t set up yet, so send this link yourself.", links: [{ label: input.data.email, url: r.url }] };
}

async function readFile(data: FormData): Promise<string | null> {
  const file = data.get("file");
  return file instanceof File && file.size > 0 && file.size < 500_000 ? file.text() : null;
}
const NO_FILE = { fields: { file: "Choose a CSV file smaller than 500 KB" } };

export async function inviteMany(data: FormData): Promise<FormState> {
  const text = await readFile(data);
  if (!text) return NO_FILE;
  let rows;
  try { rows = csvRecords(text, ["email", "role"], 100); } catch (e) { return { error: `${(e as Error).message}.` }; }
  const ctx = await requireWorkspace();
  const { data: places } = await ctx.db.from("facilities").select("id, name").eq("organisation_id", ctx.workspace.organisation_id).is("archived_at", null);
  const byName = new Map((places ?? []).map((f) => [String(f.name).toLowerCase(), f.id as string]));
  const roles = new Map(Object.entries(inviteRoles).map(([k, v]) => [v.toLowerCase(), k]));
  const list: Invite[] = [], problems: string[] = [], seen = new Set<string>();
  rows.forEach((r, n) => {
    const row = `Row ${n + 2}`;
    const p = inviteSchema.safeParse({ email: r.email, role: roles.get(r.role!.toLowerCase()) ?? r.role, access_until: "" });
    const place = r.facility ? byName.get(r.facility.toLowerCase()) : undefined;
    if (!p.success) problems.push(`${row}: ${p.error.issues[0]!.path[0] === "access_until" ? "invite licensors one at a time, with a last day of access" : p.error.issues[0]!.message}`);
    else if (r.facility && !place) problems.push(`${row}: there is no facility called ${r.facility}`);
    else if (seen.has(p.data.email.toLowerCase())) problems.push(`${row}: this email appears twice`);
    else { seen.add(p.data.email.toLowerCase()); list.push({ email: p.data.email, role: p.data.role, all: !place, facilities: place ? [place] : [], until: null }); }
  });
  if (problems.length) return { error: `Nobody was invited. ${problems.slice(0, 5).join(". ")}.${problems.length > 5 ? ` There are ${problems.length - 5} more.` : ""}` };
  const links = [], failed = [];
  let sent = 0;
  for (const i of list) {
    const r = await sendInvite(ctx, i);
    if ("error" in r) failed.push(`${i.email}: ${r.error}`);
    else if (r.sent) sent++;
    else links.push({ label: i.email, url: r.url });
  }
  return { ...(sent + links.length > 0 && { ok: `${sent + links.length} invited.${links.length ? " These need their link from you:" : ""}` }), ...(failed.length && { error: failed.join(" ") }), ...(links.length && { links }) };
}

export async function revokeInvitation(data: FormData): Promise<FormState> {
  const id = z.uuid().safeParse(data.get("id"));
  if (!id.success) return { error: "Reload the page and try again." };
  const { error } = await (await requireWorkspace()).db.rpc("revoke_invitation", { p_id: id.data });
  return error ? { error: friendlyError(error) } : { ok: "Invitation withdrawn." };
}

export async function addResident(data: FormData): Promise<FormState> {
  const input = residentSchema.extend({ facility_id: z.uuid("Choose a facility") }).safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const { db, workspace } = await requireWorkspace();
  const { error } = await db.from("residents").insert({ ...input.data, status: "active", organisation_id: workspace.organisation_id });
  return error ? { error: friendlyError(error) } : { ok: `${input.data.first_name} ${input.data.last_name} was added.` };
}

export async function importResidents(data: FormData): Promise<FormState> {
  const text = await readFile(data);
  if (!text) return NO_FILE;
  let rows;
  try { rows = csvRecords(text, ["first_name", "last_name"], 500); } catch (e) { return { error: `${(e as Error).message}.` }; }
  const { db, workspace } = await requireWorkspace();
  const { data: places } = await db.from("facilities").select("id, name").eq("organisation_id", workspace.organisation_id).is("archived_at", null);
  const all = places ?? [];
  const problems: string[] = [];
  const ready = rows.flatMap((r, n) => {
    const row = `Row ${n + 2}`;
    const p = residentSchema.safeParse({ preferred_name: "", room: "", date_of_birth: "", admitted_on: "", ...r });
    const place = r.facility ? all.find((f) => String(f.name).toLowerCase() === r.facility!.toLowerCase()) : all.length === 1 ? all[0] : undefined;
    if (!p.success) problems.push(`${row}: ${p.error.issues[0]!.message}`);
    else if (!place) problems.push(r.facility ? `${row}: there is no facility called ${r.facility}` : `${row}: add a Facility column, because you have more than one`);
    return p.success && place ? [{ ...p.data, facility_id: place.id as string, status: "active", organisation_id: workspace.organisation_id }] : [];
  });
  if (problems.length) return { error: `Nothing was imported. ${problems.slice(0, 5).join(". ")}.${problems.length > 5 ? ` There are ${problems.length - 5} more.` : ""}` };
  const { error } = await db.from("residents").insert(ready); // one statement, so it is all or nothing
  return error ? { error: `Nothing was imported. ${friendlyError(error)}` } : { ok: `${ready.length} ${ready.length === 1 ? "resident" : "residents"} imported.` };
}

export async function askForMigration(data: FormData): Promise<FormState> {
  const system = String(data.get("system") ?? "").trim().slice(0, 160);
  if (system.length < 2) return { fields: { system: "Enter the name of the system" } };
  const { db, workspace, session } = await requireWorkspace();
  const { error } = await db.rpc("submit_lead", { p_kind: "migration", p_email: session.user.email, p_name: workspace.organisation_name, p_details: { system } });
  return error ? { error: friendlyError(error) } : { ok: "Thanks. We’ll email you about moving your records." };
}

export async function saveHours(data: FormData): Promise<FormState> {
  const input = hoursSchema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const { db, workspace } = await requireWorkspace();
  let q = db.from("facility_settings").update(input.data).eq("organisation_id", workspace.organisation_id);
  if (data.get("facility_id")) q = q.eq("facility_id", z.uuid().parse(data.get("facility_id")));
  const { data: rows, error } = await q.select("facility_id");
  if (error) return { error: friendlyError(error) };
  return rows.length ? { ok: "Saved." } : { error: "Not saved. Add a facility first, or check that this workspace isn’t read-only." };
}

export async function saveRules(data: FormData): Promise<FormState> {
  const input = rulesSchema.safeParse({ ...Object.fromEntries(data), required_documents: data.getAll("required_documents") });
  if (!input.success) return { fields: fieldErrors(input.error) };
  return updateOrg({ ...input.data, settings_reviewed_at: new Date().toISOString() }, data);
}

/** The setup wizard's last step: the same hours for every facility, plus the rules. */
export async function saveSetup(data: FormData): Promise<FormState> {
  const hours = await saveHours(data);
  return hours.ok ? saveRules(data) : hours;
}

export async function skipStep(step: "staff" | "residents"): Promise<void> {
  const { db, workspace } = await requireWorkspace();
  const { data } = await db.from("organisations").select("onboarding_skipped").eq("id", workspace.organisation_id).single<{ onboarding_skipped: string[] }>();
  await updateOrg({ onboarding_skipped: [...new Set([...(data?.onboarding_skipped ?? []), z.enum(["staff", "residents"]).parse(step)])] });
  redirect(step === "staff" ? "/app/onboarding?step=residents" : "/app/onboarding?step=settings");
}
export async function dismissChecklist(): Promise<void> {
  await updateOrg({ onboarding_dismissed_at: new Date().toISOString() });
  redirect("/app");
}

export async function prepareCheckout(input: { plan: string; period: string; facilities: number }) {
  const p = z.object({ plan: z.enum(["essentials", "professional"]), period: z.enum(["monthly", "yearly"]), facilities: z.number().int().min(1).max(500) }).safeParse(input);
  const config = paddleEnv();
  if (!p.success || !config) return { error: "Online payment isn’t available right now." };
  const { db, workspace, session } = await requireWorkspace();
  const org = workspace.organisation_id;
  const { data: sub } = await db.from("subscriptions").select("status, paddle_subscription_id").eq("organisation_id", org).maybeSingle<{ status: string; paddle_subscription_id: string | null }>();
  if (!sub) return { error: "You don’t have permission to change the plan." };
  if (sub.paddle_subscription_id && sub.status !== "canceled") return { error: "You already have a plan. Use Manage plan to change it." };
  const trial = sub.status === "trialing" && !sub.paddle_subscription_id; // one trial for each organization
  const [{ data: places }, { data: people }] = await Promise.all([
    db.from("facilities").select("id").eq("organisation_id", org).is("archived_at", null).limit(1000),
    db.rpc("billing_residents", { p_org: org }),
  ]);
  if ((places?.length ?? 0) > p.data.facilities) return { error: `You have ${places!.length} facilities, so the plan needs to cover at least that many.` };
  const per = new Map<string, number>();
  for (const r of (people ?? []) as { facility_id: string; status: string }[]) if (!["discharged", "deceased"].includes(r.status)) per.set(r.facility_id, (per.get(r.facility_id) ?? 0) + 1);
  const most = Math.max(0, ...per.values()), max = plans[p.data.plan].maxResidents;
  if (most > max) return { error: `One of your facilities has ${most} residents, and ${plans[p.data.plan].name} covers ${max}. Choose a larger plan.` };
  return {
    environment: config.PADDLE_ENV, token: config.PADDLE_CLIENT_TOKEN,
    items: [{ priceId: priceId(config, p.data.plan, p.data.period, trial), quantity: p.data.facilities }],
    customData: { organisation_id: org, reference: checkoutReference(config, org) }, // no resident or staff information
    email: session.user.email ?? "", successUrl: `${env().APP_URL}/app/billing?paid=1`,
  };
}

export async function openPortal(): Promise<FormState> {
  const config = paddleEnv();
  const { db, workspace } = await requireWorkspace();
  const { data: s } = await db.from("subscriptions").select("paddle_customer_id, paddle_subscription_id").eq("organisation_id", workspace.organisation_id).maybeSingle<{ paddle_customer_id: string | null; paddle_subscription_id: string | null }>();
  if (!config || !s?.paddle_customer_id || !s.paddle_subscription_id) return { error: "There is no paid plan to manage yet." };
  try { return { redirectTo: await portalLink(config, s.paddle_customer_id, s.paddle_subscription_id) }; } catch { return { error: "The billing page didn’t open. Please try again shortly." }; }
}
