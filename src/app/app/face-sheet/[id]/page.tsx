import type { Metadata } from "next";
import Link from "next/link";
import { PrintButton } from "@/components/clinical/print-button";
import { authorities, codeStatuses, providerKinds, residentStatuses, severities } from "@/lib/clinical";
import { openResident } from "@/lib/resident";
import { age, formatDate, formatTime } from "@/lib/util";
export const metadata: Metadata = { title: "Emergency face sheet" };

/** One page for an ambulance crew or hospital: the most urgent facts first. */
export default async function FaceSheet({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, resident: r, facility, allergies } = await openResident(id);
  const [contacts, providers, diagnoses, line, place, meds] = await Promise.all([
    db.from("resident_contacts").select("name, relationship, phone, authority, is_emergency").eq("resident_id", id).is("removed_at", null).order("name").limit(20),
    db.from("resident_providers").select("kind, name, practice, phone, fax").eq("resident_id", id).is("removed_at", null).order("name").limit(20),
    db.from("diagnoses").select("description, icd10").eq("resident_id", id).is("removed_at", null).order("description").limit(100),
    db.rpc("resident_timeline", { p_resident: id, p_kind: "vitals" }),
    db.from("facilities").select("address_line1, city, state, postal_code").eq("id", r.facility_id).single<Record<string, string | null>>(),
    db.from("medication_orders").select("id, drug, strength, dose, route, prn, times, prn_reason").eq("resident_id", id).eq("status", "active").order("drug").limit(200),
  ]);
  if (contacts.error || providers.error || diagnoses.error || line.error || place.error || meds.error) throw new Error("Face sheet query failed");
  const last = (line.data as { at: string; data: { void_reason: string | null; readings: { key: string; name: string; unit: string; value: number }[] } }[]).find((s) => !s.data.void_reason);
  const people = [...contacts.data].sort((a, b) => Number(b.is_emergency) - Number(a.is_emergency)), years = age(r.date_of_birth);
  const address = [place.data.address_line1, place.data.city, place.data.state, place.data.postal_code].filter(Boolean).join(", ");
  const part = (title: string, children: React.ReactNode, className = "") => <section className={`break-inside-avoid border-t border-slate-400 pt-2 ${className}`}><h2 className="!text-base">{title}</h2><div className="text-navy-900">{children}</div></section>;
  const none = <p>None recorded</p>;
  return (
    <div className="mx-auto max-w-3xl print:max-w-none print:text-[11pt]">
      <div className="mb-6 flex items-center justify-between print:hidden"><Link className="font-medium text-blue-600 underline underline-offset-4" href={`/app/residents/${id}`}>Back to the record</Link><PrintButton /></div>
      <header className="mb-4"><p>Emergency face sheet. Confidential.</p><h1 className="text-3xl">{r.first_name} {r.last_name}{r.preferred_name && ` (${r.preferred_name})`}</h1><p className="text-lg text-navy-900">{r.date_of_birth ? `Born ${formatDate(r.date_of_birth)}, age ${years}` : "Date of birth not recorded"}{r.status !== "active" && `. ${residentStatuses[r.status]![1]}`}</p><p>{facility.name}{address && `, ${address}`}{r.room && `, room ${r.room}`}</p></header>
      <div className="mb-4 grid gap-4 border-2 border-navy-900 p-4 sm:grid-cols-2 print:grid-cols-2">
        <div><h2 className="!text-base">Allergies</h2><p className="text-lg font-bold text-critical">{allergies.length ? allergies.map((a) => `${a.substance}${a.reaction ? `: ${a.reaction}` : ""}${a.severity !== "unknown" ? ` (${severities[a.severity as keyof typeof severities].toLowerCase()})` : ""}`).join("; ") : r.no_known_allergies ? "No known allergies" : "NOT RECORDED"}</p></div>
        <div><h2 className="!text-base">Code status</h2><p className="text-lg font-bold text-navy-900">{r.code_status === "unknown" ? "NOT RECORDED" : codeStatuses[r.code_status as keyof typeof codeStatuses]}</p><p>{r.polst_on_file ? "Signed POLST on file. Send a copy." : "No POLST on file"}</p></div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 print:grid-cols-2">
        {part("Diagnoses", diagnoses.data.length ? <ul>{diagnoses.data.map((d) => <li key={d.description}>{d.description}{d.icd10 && ` (${d.icd10})`}</li>)}</ul> : none)}
        {part("Latest vitals", last ? <><p>{formatTime(last.at, facility.timezone)}</p><ul>{last.data.readings.map((v) => <li key={v.key}>{v.name}: {v.value} {v.unit}</li>)}</ul></> : none)}
        {part("Contacts", people.length ? <ul className="space-y-1">{people.map((c) => <li key={c.name + c.relationship}><strong>{c.name}</strong>, {c.relationship.toLowerCase()}{c.is_emergency && ", emergency contact"}{c.authority !== "none" && `, ${authorities[c.authority as keyof typeof authorities].toLowerCase()}`}<br />{c.phone ?? "No phone number"}</li>)}</ul> : none)}
        {part("Providers", providers.data.length ? <ul className="space-y-1">{providers.data.map((p) => <li key={p.kind + p.name}><strong>{p.name}</strong>, {providerKinds[p.kind as keyof typeof providerKinds].toLowerCase()}{p.practice && `, ${p.practice}`}<br />{p.phone ?? "No phone number"}{p.fax && `, fax ${p.fax}`}</li>)}</ul> : none)}
        {part("Communication and diet", <p>{[r.language && `Speaks ${r.language}`, r.diet && `Diet: ${r.diet}`, r.diet_texture && `Texture: ${r.diet_texture}`].filter(Boolean).join(". ") || "Not recorded"}</p>)}
        {part("Key care instructions", <p className="whitespace-pre-wrap">{r.care_instructions ?? "Not recorded"}</p>)}
        {part("Medical history and directives", <p className="whitespace-pre-wrap">{[r.medical_history, r.advance_directives].filter(Boolean).join("\n") || "Not recorded"}</p>, "sm:col-span-2 print:col-span-2")}
        {part("Medications", meds.data.length ? <ul>{meds.data.map((m) => <li key={m.id}><strong>{m.drug} {m.strength}</strong>, {m.dose}, {m.route}, {m.prn ? `as needed for ${m.prn_reason?.toLowerCase()}` : (m.times as string[]).map((t) => t.slice(0, 5)).join(", ")}</li>)}</ul> : <p>None recorded in CareSync. Attach any paper medication record.</p>, "sm:col-span-2 print:col-span-2")}
      </div>
      <p className="mt-6 text-sm">Printed from CareSync on {formatTime(new Date().toISOString(), facility.timezone)}. Check the live record for changes.</p>
    </div>
  );
}
