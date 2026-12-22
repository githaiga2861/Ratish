import { strToU8, zipSync } from "fflate";
import { toCsv } from "@/lib/csv";
import { requireWorkspace } from "@/lib/session";

const tables: [name: string, key: string][] = [
  ["organisations", "id"], ["facilities", "id"], ["facility_settings", "facility_id"], ["residents", "id"], ["resident_assignments", "id"],
  ["resident_contacts", "id"], ["resident_providers", "id"], ["diagnoses", "id"], ["allergies", "id"], ["progress_notes", "id"], ["vital_sets", "id"], ["vital_readings", "id"],
  ["incidents", "id"], ["incident_notices", "id"], ["clinical_alerts", "id"],
  ...["assessments", "care_plans", "care_plan_items", "signatures", "tasks", "task_completions", "documents", "wounds", "wound_checks", "behavior_logs", "delegations", "delegation_visits", "medication_orders", "dose_records", "stock_moves", "refill_requests", "med_reconciliations",
    "family_access", "credentials", "policies", "policy_acks", "shifts", "time_off", "time_entries", "handovers", "rates", "invoices", "invoice_lines", "payments", "fund_entries", "drills", "action_plans", "inquiries", "family_updates", "messages", "visits", "form_templates", "form_entries"].map((t): [string, string] => [t, "id"]),
  ["memberships", "id"], ["subscriptions", "organisation_id"], ["subscription_payments", "id"], ["audit_log", "id"],
];

/** A full copy of the organization's records. Works even when the subscription has lapsed. */
export async function GET() {
  const { db, workspace } = await requireWorkspace();
  const org = workspace.organisation_id;
  const { error: refused } = await db.rpc("record_export", { p_org: org });
  if (refused) return new Response("Only an administrator can download the records.", { status: 403 });
  const files: Record<string, Uint8Array> = {};
  for (const [table, key] of tables) {
    const rows: Record<string, unknown>[] = [];
    for (;;) { // page by key, never relying on the 1,000-row default
      let q = db.from(table).select("*").eq(table === "organisations" ? "id" : "organisation_id", org).order(key).limit(1000);
      if (rows.length) q = q.gt(key, rows.at(-1)![key] as string);
      const { data, error } = await q;
      if (error) throw new Error(`Export failed on ${table}`);
      rows.push(...data);
      if (data.length < 1000) break;
    }
    files[`${table.replace("organisations", "organization")}.csv`] = strToU8("\uFEFF" + toCsv(rows));
  }
  const name = `caresync-export-${new Date().toISOString().slice(0, 10)}.zip`;
  return new Response(new Uint8Array(zipSync(files)), { headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" } });
}
