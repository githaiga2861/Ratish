"use client";
import { useState } from "react";
import * as act from "@/app/app/clinical-actions";
import { Alert, Choice, Field } from "@/components/ui";
import { ActionForm } from "@/components/ui/action-form";
import { keep } from "@/lib/offline";
import * as C from "@/lib/clinical";
import type { ProfileList } from "@/lib/schemas";

type E = Record<string, string>;
const Hidden = ({ values }: { values: Record<string, string> }) => Object.entries(values).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
const Check = ({ name, label, on }: { name: string; label: string; on?: boolean }) => <label className="flex min-h-10 items-center gap-2.5"><input type="checkbox" name={name} defaultChecked={on} />{label}</label>;
const When = ({ e, label = "Time" }: { e: E; label?: string }) => <Field label={label} name="at" type="datetime-local" hint="Leave empty if it is happening now." error={e.at} />;

/** Without a connection the note waits, encrypted, on this device. The time it was written goes with it. */
const later = async (user: string, data: FormData) => {
  const note = Object.fromEntries([...data].map(([k, v]) => [k, String(v)]));
  if (!note.body?.trim()) return { fields: { body: "Write a note" } };
  await keep(user, { ...note, client_key: crypto.randomUUID(), written_at: new Date().toISOString() });
  return { ok: "Kept on this device. The message at the top says when it has been sent." };
};
export const NoteForm = ({ resident, user }: { resident: string; user: string }) => (
  <ActionForm offline={(data) => later(user, data)} action={act.addNote} submit="Sign note" pendingLabel="Signing…" resetOnSuccess>{(e) => <><Hidden values={{ resident_id: resident }} />
    <Field label="Note" name="body" rows={5} maxLength={10000} required error={e.body} />
    <Choice label="How important is it?" name="flag" options={C.flags} defaultValue="routine" error={e.flag} />
    <When e={e} label="Time it happened" /></>}</ActionForm>
);
export const AmendForm = ({ resident, note, body, flag }: { resident: string; note: string; body: string; flag: string }) => (
  <ActionForm action={act.amendNote} submit="Sign amendment" pendingLabel="Signing…">{(e) => <><Hidden values={{ resident_id: resident, note_id: note }} />
    <Field label="Corrected note" name="body" rows={6} maxLength={10000} required defaultValue={body} error={e.body} />
    <Choice label="How important is it?" name="flag" options={C.flags} defaultValue={flag} error={e.flag} />
    <Field label="Why is it being amended?" name="reason" required error={e.reason} /></>}</ActionForm>
);

export interface VitalType { key: string; name: string; unit: string; common: boolean }
export function VitalsForm({ resident, types }: { resident: string; types: VitalType[] }) {
  const input = (t: VitalType, e: E) => <Field key={t.key} label={`${t.name} (${t.unit})`} name={`v_${t.key}`} inputMode="decimal" autoComplete="off" error={e[`v_${t.key}`]} mark={false} />;
  return (
    <ActionForm action={act.recordVitals} submit="Save vitals" resetOnSuccess>{(e) => <><Hidden values={{ resident_id: resident }} />
      <div className="grid gap-4 sm:grid-cols-2">{types.filter((t) => t.common).map((t) => input(t, e))}</div>
      <details><summary className="cursor-pointer font-medium text-navy-900">More measurements</summary><div className="mt-4 grid gap-4 sm:grid-cols-2">{types.filter((t) => !t.common).map((t) => input(t, e))}</div></details>
      <When e={e} label="Time taken" /><Field label="Comment" name="note" maxLength={1000} error={e.note} /></>}</ActionForm>
  );
}
export const VoidForm = ({ set }: { set: string }) => <ActionForm action={act.voidVitals} submit="Mark as a mistake" variant="danger" guard={false}>{(e) => <><Hidden values={{ set_id: set }} /><Field label="Reason" name="reason" required error={e.reason} /></>}</ActionForm>;
export const LimitForm = ({ resident, vital, low, high, unit }: { resident: string; vital: string; low: number | null; high: number | null; unit: string }) => (
  <ActionForm action={act.setLimit} submit="Save limits" guard={false}>{(e) => <><Hidden values={{ resident_id: resident, key: vital }} /><div className="grid grid-cols-2 gap-4"><Field label={`Alert below (${unit})`} name="low" inputMode="decimal" defaultValue={low ?? ""} error={e.low} /><Field label={`Alert above (${unit})`} name="high" inputMode="decimal" defaultValue={high ?? ""} error={e.high} /></div></>}</ActionForm>
);

export function ResidentProfileForm({ initial }: { initial: Record<string, unknown> & { id: string } }) {
  const v = (k: string) => (initial[k] as string | null) ?? "";
  const two = "grid gap-5 sm:grid-cols-2";
  return (
    <ActionForm action={act.saveResident} submit="Save profile">{(e) => { const f = (name: string, label: string, more = {}) => <Field label={label} name={name} defaultValue={v(name)} error={e[name]} {...more} />; return <><Hidden values={{ resident_id: initial.id }} />
      <div className={two}>{f("first_name", "First name", { required: true })}{f("last_name", "Last name", { required: true })}</div>
      <div className={two}>{f("preferred_name", "Preferred name")}{f("pronouns", "Pronouns")}</div>
      <div className={two}>{f("date_of_birth", "Date of birth", { type: "date" })}{f("room", "Room")}</div>
      <div className={two}>{f("admitted_on", "Admitted", { type: "date" })}{f("admission_source", "Admitted from")}</div>
      <div className={two}>{f("language", "Language")}{f("religion", "Religion")}</div>
      {f("cultural_preferences", "Cultural preferences", { rows: 2 })}
      <Field label="Code status" name="code_status" options={C.codeStatuses} required defaultValue={v("code_status")} error={e.code_status} />
      <Check name="polst_on_file" label="Signed POLST on file" on={!!initial.polst_on_file} />
      {f("advance_directives", "Advance directives", { rows: 2 })}
      <div className={two}>{f("diet", "Diet")}{f("diet_texture", "Food and drink texture")}</div>
      {f("care_instructions", "Key care instructions", { rows: 3, hint: "Shown to every caregiver at the top of the record." })}
      {f("medical_history", "Medical history", { rows: 5 })}</>; }}</ActionForm>
  );
}
export const StatusForm = ({ resident, status }: { resident: string; status: string }) => (
  <ActionForm action={act.changeStatus} submit="Change status" guard={false}>{(e) => <><Hidden values={{ resident_id: resident }} /><Field label="Status" name="status" required defaultValue={status} options={Object.fromEntries(Object.entries(C.residentStatuses).map(([k, [, t]]) => [k, t]))} error={e.status} hint="Discharged or Deceased closes the record. It stays readable, and notes can be finished for 3 days." /></>}</ActionForm>
);
export const NoAllergiesForm = ({ resident }: { resident: string }) => <ActionForm action={act.setNoKnownAllergies} submit="Record no known allergies" variant="secondary" guard={false}>{() => <Hidden values={{ resident_id: resident }} />}</ActionForm>;

export function ItemForm({ list, resident }: { list: ProfileList; resident: string }) {
  return (
    <ActionForm action={act.addProfileItem} submit="Add" resetOnSuccess>{(e) => <><Hidden values={{ resident_id: resident, list }} />
      {list === "allergies" && <><Field label="Allergic to" name="substance" required error={e.substance} /><div className="grid gap-5 sm:grid-cols-2"><Field label="Type" name="kind" options={C.allergyKinds} required /><Field label="Severity" name="severity" options={C.severities} required /></div><Field label="Reaction" name="reaction" error={e.reaction} /></>}
      {list === "diagnoses" && <><Field label="Diagnosis" name="description" required error={e.description} /><Field label="ICD-10 code" name="icd10" error={e.icd10} /></>}
      {list === "resident_contacts" && <><Field label="Name" name="name" required error={e.name} /><Field label="Relationship" name="relationship" required error={e.relationship} /><div className="grid gap-5 sm:grid-cols-2"><Field label="Phone" name="phone" type="tel" error={e.phone} /><Field label="Email" name="email" type="email" error={e.email} /></div><Field label="Legal authority" name="authority" options={C.authorities} required /><Check name="is_emergency" label="Call in an emergency" /></>}
      {list === "resident_providers" && <><Field label="Type" name="kind" options={C.providerKinds} required /><Field label="Name" name="name" required error={e.name} /><Field label="Practice or company" name="practice" error={e.practice} /><div className="grid gap-5 sm:grid-cols-2"><Field label="Phone" name="phone" type="tel" error={e.phone} /><Field label="Fax" name="fax" type="tel" error={e.fax} /></div><Field label="Email" name="email" type="email" error={e.email} /></>}
    </>}</ActionForm>
  );
}
export const RemoveItemForm = ({ list, id }: { list: ProfileList; id: string }) => <ActionForm action={act.removeProfileItem} submit="Remove" variant="danger" guard={false}>{() => <Hidden values={{ list, id }} />}</ActionForm>;

export const ReportNow = () => <Alert tone="critical">If someone is in danger, call 911 first. In Washington this must be reported to DSHS immediately: call <a className="font-semibold underline" href={`tel:${C.DSHS_PHONE}`}>{C.DSHS_PHONE}</a> or <a className="font-semibold underline" href={C.DSHS_ONLINE} target="_blank" rel="noreferrer">report online</a>. Don’t wait to finish this form.</Alert>;
export function IncidentForm({ resident, facilities }: { resident?: { id: string; name: string }; facilities: { id: string; name: string }[] }) {
  const [kind, setKind] = useState("");
  return (
    <div onChange={(e) => { const t: EventTarget = e.target; if (t instanceof HTMLSelectElement && t.name === "kind") setKind(t.value); }}>
      <ActionForm action={act.reportIncident} submit="Sign and submit report" pendingLabel="Submitting…">{(e) => <>
        {resident ? <Hidden values={{ resident_id: resident.id }} /> : <Field label="Facility" name="facility_id" required options={Object.fromEntries(facilities.map((f) => [f.id, f.name]))} error={e.facility_id} />}
        <Field label="What happened?" name="kind" required defaultValue="" options={{ "": "Choose…", ...C.incidentKinds }} error={e.kind} />
        {C.urgentKinds.includes(kind) && <ReportNow />}
        <div className="grid gap-5 sm:grid-cols-2"><Field label="When" name="at" type="datetime-local" required error={e.at} /><Field label="Where" name="place" required error={e.place} /></div>
        <Choice label="Injury" name="injury" options={C.injuries} error={e.injury} />
        <Field label="Describe what happened" name="description" rows={5} maxLength={10000} required hint="Facts only: what you saw and heard, in order." error={e.description} />
        <Field label="What did you do right away?" name="immediate_action" rows={3} maxLength={5000} required error={e.immediate_action} />
        <Field label="Treatment given" name="treatment" rows={2} error={e.treatment} /><Field label="Who saw it?" name="witnesses" error={e.witnesses} />
        <p className="text-sm text-slate-600">Your name and the time are added when you submit. The report can’t be changed afterward.</p>
      </>}</ActionForm>
    </div>
  );
}
export function NoticeForm({ incident, party, must }: { incident: string; party: string; must: boolean }) {
  const [skip, setSkip] = useState(false);
  return (
    <ActionForm action={act.addNotice} submit="Record" guard={false}>{(e) => <><Hidden values={{ incident_id: incident, party, outcome: skip ? "not_needed" : "notified" }} />
      {!must && <label className="flex min-h-10 items-center gap-2.5"><input type="checkbox" checked={skip} onChange={(x) => setSkip(x.target.checked)} />This wasn’t needed</label>}
      {skip ? <Field label="Why not?" name="reason" required error={e.reason} /> : <><Field label="Who did you reach?" name="person" error={e.person} /><Field label="How" name="method" options={C.methods} required error={e.method} /><When e={e} /></>}</>}</ActionForm>
  );
}
export const ReviewForm = ({ incident, initial }: { incident: string; initial: Record<string, string | null> }) => (
  <ActionForm action={act.saveReview} submit="Save review">{(e) => <><Hidden values={{ incident_id: incident }} />
    <Field label="Investigation" name="investigation" rows={4} defaultValue={initial.investigation ?? ""} error={e.investigation} /><Field label="Root cause" name="root_cause" rows={2} defaultValue={initial.root_cause ?? ""} error={e.root_cause} />
    <Field label="Corrective action" name="corrective_action" rows={3} defaultValue={initial.corrective_action ?? ""} error={e.corrective_action} />
    <div className="grid gap-5 sm:grid-cols-2"><Field label="Who will do it" name="corrective_owner" defaultValue={initial.corrective_owner ?? ""} error={e.corrective_owner} /><Field label="Due" name="corrective_due" type="date" defaultValue={initial.corrective_due ?? ""} error={e.corrective_due} /></div></>}</ActionForm>
);
export const CloseForm = ({ incident }: { incident: string }) => <ActionForm action={act.closeIncident} submit="Sign and close" guard={false}>{() => <Hidden values={{ incident_id: incident }} />}</ActionForm>;
export const AcknowledgeForm = ({ id }: { id: string }) => <ActionForm action={act.acknowledgeAlert} submit="Acknowledge" variant="secondary" guard={false}>{() => <Hidden values={{ id }} />}</ActionForm>;
export const ResolveForm = ({ id }: { id: string }) => <ActionForm action={act.resolveAlert} submit="Save follow-up">{(e) => <><Hidden values={{ id }} /><Field label="What was done?" name="follow_up" rows={4} required error={e.follow_up} /></>}</ActionForm>;
