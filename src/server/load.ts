import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { permissions, requireWorkspace } from "@/lib/session";

export function must<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error || r.data === null) throw new Error("A page query failed", { cause: r.error });
  return r.data as NonNullable<T>;
}
export interface Place { id: string; name: string; timezone: string }
/** Workspace, permissions and the homes this person can see. Pass a permission to hide the page from everyone else. */
export const load = cache(async (need?: string) => {
  const ctx = await requireWorkspace(), can = await permissions();
  if (need && !can.has(need)) notFound();
  const org = ctx.workspace.organisation_id;
  const places = must(await ctx.db.from("facilities").select("id, name, timezone").eq("organisation_id", org).is("archived_at", null).order("name").limit(500)) as Place[];
  return { ...ctx, can, org, places, zone: new Map(places.map((p) => [p.id, p.timezone])), write: ctx.workspace.writable, admin: ctx.workspace.role_key === "org_admin" };
});
export const residentNames = cache(async () => {
  const { db, workspace } = await requireWorkspace();
  const rows = must(await db.from("residents").select("id, first_name, last_name, preferred_name, status, facility_id").eq("organisation_id", workspace.organisation_id).order("last_name").limit(1000)) as { id: string; first_name: string; last_name: string; preferred_name: string | null; status: string; facility_id: string }[];
  return rows.map((r) => ({ ...r, name: `${r.preferred_name ?? r.first_name} ${r.last_name}`, here: !["discharged", "deceased"].includes(r.status) }));
});
export const staffNames = cache(async () => {
  const { db, workspace } = await requireWorkspace();
  return must(await db.rpc("team", { p_org: workspace.organisation_id })) as { id: string; user_id: string; display_name: string; role_key: string; status: string; all_facilities: boolean; facility_ids: string[] }[];
});
export const myMembership = cache(async () => {
  const { db, workspace, session } = await requireWorkspace();
  return must(await db.from("memberships").select("id, display_name").eq("organisation_id", workspace.organisation_id).eq("user_id", session.user.id).single<{ id: string; display_name: string }>());
});
/** People who give care or run the home. Family members and inspectors are never offered for work. */
export const workers = async () => (await staffNames()).filter((s) => s.status === "active" && !["family_member", "licensor"].includes(s.role_key));
/** Names and homes only: billing staff don't see the clinical record. */
export const billingResidents = cache(async () => {
  const { db, org, places } = await load(), home = new Map(places.map((p) => [p.id, p]));
  const rows = must(await db.rpc("billing_residents", { p_org: org })) as { id: string; facility_id: string; first_name: string; last_name: string; status: string }[];
  return rows.map((r) => ({ id: r.id, status: r.status, name: `${r.first_name} ${r.last_name}`, facility_name: home.get(r.facility_id)?.name ?? "", timezone: home.get(r.facility_id)?.timezone ?? "America/Los_Angeles" }));
});
