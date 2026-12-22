"use server";
import { z } from "zod";
import { fieldErrors } from "@/lib/schemas";
import { supabase } from "@/lib/supabase/server";
import { friendlyError, type FormState } from "@/lib/util";

const schema = z.object({ id: z.uuid(), status: z.enum(["active", "suspended"]), reason: z.string().trim().min(5, "Give a short reason").max(500) });

export async function setOrganisationStatus(data: FormData): Promise<FormState> {
  const input = schema.safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const { id, status, reason } = input.data;
  // The database function checks that the caller is a platform admin with MFA.
  const { error } = await (await supabase()).rpc("platform_set_organisation_status", { p_org: id, p_status: status, p_reason: reason });
  return error ? { error: friendlyError(error) } : { ok: status === "active" ? "Reactivated." : "Suspended." };
}

export async function recordBaa(data: FormData): Promise<FormState> {
  const input = z.object({ id: z.uuid(), reference: z.string().trim().min(5, "Say where the signed copy is kept").max(300) }).safeParse(Object.fromEntries(data));
  if (!input.success) return { fields: fieldErrors(input.error) };
  const { error } = await (await supabase()).rpc("platform_record_baa", { p_org: input.data.id, p_reference: input.data.reference });
  return error ? { error: friendlyError(error) } : { ok: "Recorded. Practice mode is off." };
}

export async function setLeadStatus(data: FormData): Promise<FormState> {
  const input = z.object({ id: z.uuid(), status: z.enum(["new", "contacted", "closed"]) }).safeParse(Object.fromEntries(data));
  if (!input.success) return { error: "Reload the page and try again." };
  const { error } = await (await supabase()).rpc("platform_set_lead_status", { p_id: input.data.id, p_status: input.data.status });
  return error ? { error: friendlyError(error) } : { ok: "Updated." };
}
