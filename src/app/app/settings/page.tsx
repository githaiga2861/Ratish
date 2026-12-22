import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { Modal } from "@/components/ui/confirm";
import { List, Pop, Row } from "@/components/app/kit";
import { AutoForm } from "@/components/ui/auto-form";
import { requireWorkspace } from "@/lib/session";
import { HoursForm, ProfileForm, RulesForm, type Hours } from "./form";
export const metadata: Metadata = { title: "Settings" };
export default async function Settings() {
  const { db, workspace } = await requireWorkspace();
  if (workspace.role_key !== "org_admin") notFound();
  const org = workspace.organisation_id;
  const [details, places, hours] = await Promise.all([
    db.from("organisations").select("legal_name, npi, address_line1, city, postal_code, note_expectation, idle_timeout_minutes, required_documents, med_window_minutes, receipt_prefix").eq("id", org).single(),
    db.from("facilities").select("id, name, public_slug, public_intro, public_phone, beds_open").eq("organisation_id", org).is("archived_at", null).order("name"),
    db.from("facility_settings").select("facility_id, day_start, evening_start, night_start, med_pass_times").eq("organisation_id", org),
  ]);
  if (details.error || places.error || hours.error) throw new Error("Settings query failed");
  const byFacility = new Map(hours.data.map((h) => [h.facility_id, h as unknown as Hours]));
  const section = "grid gap-6 border-t border-slate-200 py-8 lg:grid-cols-[15rem_minmax(0,32rem)]";
  return (<><PageHeader title="Settings" />
    <section className={section}><h2 className="text-lg">Organization</h2><ProfileForm initial={details.data} /></section>
    <section className={section}><h2 className="text-lg">Shifts and medication times</h2><ul className="divide-y divide-slate-200 border-y border-slate-200">{places.data.map((p) => { const h = byFacility.get(p.id)!; return <li key={p.id} className="flex items-center justify-between gap-4 py-3"><span><span className="block font-medium text-navy-900">{p.name}</span>{[h.day_start, h.evening_start, h.night_start].filter(Boolean).map((t) => t!.slice(0, 5)).join(", ")}</span><Modal trigger="Change" title={`Hours for ${p.name}`}><HoursForm hours={h} facility={p.id} /></Modal></li>; })}</ul></section>
    <section className={section}><h2 className="text-lg">Rules</h2><RulesForm rules={details.data} /></section>
    <section className={section}><h2 className="text-lg">Med pass</h2><AutoForm op="org.meds" submit="Save" keep fields={[{ name: "minutes", label: "Minutes before and after the set time that count as on time", type: "number", required: true, value: details.data.med_window_minutes, hint: "Outside this, staff must give a reason. Ask your nurse what your policy says." }]} /></section>
    <section className={section}><h2 className="text-lg">Receipts and invoices</h2><AutoForm op="org.prefix" submit="Save" keep fields={[{ name: "prefix", label: "Letters at the start of each number", required: true, value: details.data.receipt_prefix ?? "", hint: "2 to 6 letters. Numbers look like CGC-202612-0001." }]} /></section>
    <section className={section}><h2 className="text-lg">Public pages</h2><List>{places.data.map((p) => <Row key={p.id} title={p.name} detail={p.public_slug ? <a className="text-blue-600 underline" href={`/homes/${p.public_slug}`}>/homes/{p.public_slug}</a> : "Not public"} actions={<Pop open="Change" title={`Public page for ${p.name}`} op="facility.public" submit="Save" keep hidden={{ id: p.id }} fields={[{ name: "slug", label: "Web address name", value: p.public_slug, hint: "Letters, numbers and dashes. Leave empty to take the page down." }, { name: "intro", label: "About the home", type: "area", value: p.public_intro }, { name: "phone", label: "Phone", type: "tel", value: p.public_phone }, { name: "beds_open", label: "A room is available", type: "check", value: p.beds_open }]} />} />)}</List></section>
    <section className={section}><h2 className="text-lg">Your records</h2><div><p className="mb-4">Download everything in this workspace as spreadsheets. The download is written to the audit log.</p><a className="inline-flex min-h-10 items-center rounded-md border border-slate-300 px-4 text-sm font-semibold text-navy-900 hover:bg-slate-50" href="/app/export" download>Download records</a></div></section>
  </>);
}
