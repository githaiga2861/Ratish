"use server";
import { requireWorkspace } from "@/lib/session";
export async function markRead(facility: string, resident: string | null) { const { db, workspace } = await requireWorkspace(); await db.rpc("mark_read", { p_org: workspace.organisation_id, p_facility: facility, p_resident: resident }); }
