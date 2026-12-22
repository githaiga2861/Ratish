import type { Metadata } from "next";
import { ItemForm, NoAllergiesForm, RemoveItemForm, ResidentProfileForm, StatusForm } from "@/components/clinical/forms";
import { Status } from "@/components/ui";
import { Modal } from "@/components/ui/confirm";
import { allergyKinds, authorities, providerKinds, severities } from "@/lib/clinical";
import { openResident } from "@/lib/resident";
import type { ProfileList } from "@/lib/schemas";
import { permissions } from "@/lib/session";
import { formatDate } from "@/lib/util";
export const metadata: Metadata = { title: "Profile" };
type Row = Record<string, string | null> & { id: string };

export default async function Profile({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, workspace, resident: r, allergies, open } = await openResident(id);
  const can = await permissions();
  const edit = workspace.writable && can.has("resident.update"), change = edit && open;
  const [contacts, providers, diagnoses] = await Promise.all([
    db.from("resident_contacts").select("id, name, relationship, phone, email, authority, is_emergency").eq("resident_id", id).is("removed_at", null).order("name").limit(100),
    db.from("resident_providers").select("id, kind, name, practice, phone, fax, email").eq("resident_id", id).is("removed_at", null).order("name").limit(100),
    db.from("diagnoses").select("id, description, icd10").eq("resident_id", id).is("removed_at", null).order("description").limit(200),
  ]);
  if (contacts.error || providers.error || diagnoses.error) throw new Error("Profile query failed");
  const facts: [string, string | null][] = [["Preferred name", r.preferred_name], ["Pronouns", r.pronouns], ["Language", r.language], ["Religion", r.religion], ["Cultural preferences", r.cultural_preferences], ["Admitted", r.admitted_on && formatDate(r.admitted_on)], ["Admitted from", r.admission_source], ["Diet", r.diet], ["Food and drink texture", r.diet_texture], ["Advance directives", r.advance_directives], ["Medical history", r.medical_history]];
  const block = (list: ProfileList, title: string, add: string, rows: Row[], show: (x: Row) => React.ReactNode, empty: React.ReactNode) => (
    <section className="border-t border-slate-200 py-6"><div className="mb-3 flex items-center justify-between gap-3"><h2 className="text-lg">{title}</h2>{change && <Modal trigger="Add" title={add}><ItemForm list={list} resident={id} /></Modal>}</div>
      {rows.length === 0 ? empty : <ul className="divide-y divide-slate-200">{rows.map((x) => <li key={x.id} className="flex items-start justify-between gap-4 py-3"><div className="min-w-0 break-words">{show(x)}</div>{change && <Modal trigger="Remove" title={`Remove ${x.name ?? x.substance ?? x.description}?`} variant="quiet"><p className="mb-5">It disappears from the profile. The audit log keeps a copy.</p><RemoveItemForm list={list} id={x.id} /></Modal>}</li>)}</ul>}</section>);
  const reach = (x: Row) => <p className="text-slate-600">{[x.phone, x.fax && `Fax ${x.fax}`, x.email].filter(Boolean).join(", ") || "No contact details"}</p>;
  return (
    <div className="max-w-3xl">
      <div className="mb-5 flex flex-wrap gap-2">{change && <Modal trigger="Edit profile" title="Edit profile" variant="primary"><ResidentProfileForm initial={{ ...r }} /></Modal>}{edit && <Modal trigger="Change status" title="Change status"><StatusForm resident={id} status={r.status} /></Modal>}</div>
      <dl className="grid gap-x-8 gap-y-4 pb-6 sm:grid-cols-2">{facts.map(([k, v]) => <div key={k} className={k === "Medical history" ? "sm:col-span-2" : ""}><dt className="text-sm text-slate-600">{k}</dt><dd className="whitespace-pre-wrap break-words text-navy-900">{v ?? "Not recorded"}</dd></div>)}</dl>
      {block("allergies", "Allergies", "Add an allergy", allergies as unknown as Row[], (x) => <><p className="font-medium text-navy-900">{x.substance}</p><p className="text-slate-600">{[allergyKinds[x.kind as keyof typeof allergyKinds], severities[x.severity as keyof typeof severities], x.reaction].filter(Boolean).join(", ")}</p></>, r.no_known_allergies ? <p>No known allergies.</p> : <><p className="mb-3">Not recorded yet.</p>{change && <NoAllergiesForm resident={id} />}</>)}
      {block("diagnoses", "Diagnoses", "Add a diagnosis", diagnoses.data as Row[], (x) => <p className="font-medium text-navy-900">{x.description}{x.icd10 && <span className="font-normal text-slate-600"> ({x.icd10})</span>}</p>, <p>None recorded.</p>)}
      {block("resident_contacts", "Family and contacts", "Add a contact", contacts.data as Row[], (x) => <><p className="font-medium text-navy-900">{x.name}, {x.relationship?.toLowerCase()} {x.is_emergency && <Status tone="info">Emergency contact</Status>}</p>{x.authority !== "none" && <p>{authorities[x.authority as keyof typeof authorities]}</p>}{reach(x)}</>, <p>None recorded.</p>)}
      {block("resident_providers", "Providers", "Add a provider", providers.data as Row[], (x) => <><p className="font-medium text-navy-900">{x.name}</p><p>{[providerKinds[x.kind as keyof typeof providerKinds], x.practice].filter(Boolean).join(", ")}</p>{reach(x)}</>, <p>None recorded.</p>)}
    </div>
  );
}
