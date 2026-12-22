import "server-only";
import { notFound } from "next/navigation";
import { cache } from "react";
import { requireWorkspace } from "./session";

export interface Resident {
  id: string; organisation_id: string; facility_id: string; first_name: string; last_name: string; preferred_name: string | null; pronouns: string | null; date_of_birth: string | null; room: string | null;
  status: string; admitted_on: string | null; discharged_on: string | null; admission_source: string | null; language: string | null; religion: string | null; cultural_preferences: string | null;
  code_status: string; polst_on_file: boolean; advance_directives: string | null; diet: string | null; diet_texture: string | null; medical_history: string | null; care_instructions: string | null; no_known_allergies: boolean;
}
export interface Allergy { id: string; substance: string; kind: string; severity: string; reaction: string | null }

/** Opens a resident's record once per request, and writes that to the audit log. */
export const openResident = cache(async (id: string) => {
  const { db, workspace } = await requireWorkspace();
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: r, error } = await db.rpc("open_resident", { p_id: id }).maybeSingle<Resident>();
  if (error) throw new Error("Resident query failed");
  if (!r || r.organisation_id !== workspace.organisation_id) notFound();
  const [facility, allergies] = await Promise.all([
    db.from("facilities").select("name, timezone").eq("id", r.facility_id).single<{ name: string; timezone: string }>(),
    db.from("allergies").select("id, substance, kind, severity, reaction").eq("resident_id", id).is("removed_at", null).order("substance").limit(200),
  ]);
  if (facility.error || allergies.error) throw new Error("Resident query failed");
  return { db, workspace, resident: r, facility: facility.data, allergies: allergies.data as Allergy[], open: !["discharged", "deceased"].includes(r.status) };
});
export const fullName = (r: Pick<Resident, "first_name" | "last_name" | "preferred_name">) => `${r.preferred_name ?? r.first_name} ${r.last_name}`;
