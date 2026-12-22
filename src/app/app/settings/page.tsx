import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { Modal } from "@/components/ui/confirm";
import { requireWorkspace } from "@/lib/session";
import { HoursForm, ProfileForm, RulesForm, type Hours } from "./form";
export const metadata: Metadata = { title: "Settings" };
export default async function Settings() {
  const { db, workspace } = await requireWorkspace();
  if (workspace.role_key !== "org_admin") notFound();
  const org = workspace.organisation_id;
  const [details, places, hours] = await Promise.all([
    db.from("organisations").select("legal_name, npi, address_line1, city, postal_code, note_expectation, idle_timeout_minutes, required_documents").eq("id", org).single(),
    db.from("facilities").select("id, name").eq("organisation_id", org).is("archived_at", null).order("name"),
    db.from("facility_settings").select("facility_id, day_start, evening_start, night_start, med_pass_times").eq("organisation_id", org),
  ]);
  if (details.error || places.error || hours.error) throw new Error("Settings query failed");
  const byFacility = new Map(hours.data.map((h) => [h.facility_id, h as unknown as Hours]));
  const section = "grid gap-6 border-t border-slate-200 py-8 lg:grid-cols-[15rem_minmax(0,32rem)]";
  return (<><PageHeader title="Settings" />
    <section className={section}><h2 className="text-lg">Organization</h2><ProfileForm initial={details.data} /></section>
    <section className={section}><h2 className="text-lg">Shifts and medication times</h2><ul className="divide-y divide-slate-200 border-y border-slate-200">{places.data.map((p) => { const h = byFacility.get(p.id)!; return <li key={p.id} className="flex items-center justify-between gap-4 py-3"><span><span className="block font-medium text-navy-900">{p.name}</span>{[h.day_start, h.evening_start, h.night_start].filter(Boolean).map((t) => t!.slice(0, 5)).join(", ")}</span><Modal trigger="Change" title={`Hours for ${p.name}`}><HoursForm hours={h} facility={p.id} /></Modal></li>; })}</ul></section>
    <section className={section}><h2 className="text-lg">Rules</h2><RulesForm rules={details.data} /></section>
    <section className={section}><h2 className="text-lg">Your records</h2><div><p className="mb-4">Download everything in this workspace as spreadsheets. The download is written to the audit log.</p><a className="inline-flex min-h-10 items-center rounded-md border border-slate-300 px-4 text-sm font-semibold text-navy-900 hover:bg-slate-50" href="/app/export" download>Download records</a></div></section>
  </>);
}
