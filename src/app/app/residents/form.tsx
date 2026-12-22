"use client";
import { Field } from "@/components/ui";
import { ActionForm } from "@/components/ui/action-form";
import { addResident, askForMigration, importResidents } from "../actions";

export const ResidentForm = ({ facilities }: { facilities: { id: string; name: string }[] }) => (
  <ActionForm action={addResident} submit="Add resident" resetOnSuccess>{(e) => <>
    <div className="grid gap-5 sm:grid-cols-2"><Field label="First name" name="first_name" required error={e.first_name} /><Field label="Last name" name="last_name" required error={e.last_name} /></div>
    <Field label="Preferred name" name="preferred_name" error={e.preferred_name} />
    <div className="grid gap-5 sm:grid-cols-2"><Field label="Date of birth" name="date_of_birth" type="date" error={e.date_of_birth} /><Field label="Admitted" name="admitted_on" type="date" error={e.admitted_on} /></div>
    <div className="grid gap-5 sm:grid-cols-2"><Field label="Facility" name="facility_id" required options={Object.fromEntries(facilities.map((f) => [f.id, f.name]))} error={e.facility_id} /><Field label="Room" name="room" error={e.room} /></div>
  </>}</ActionForm>
);
export const ResidentImportForm = () => (
  <ActionForm action={importResidents} submit="Import residents" pendingLabel="Importing…" resetOnSuccess>{(e) => <Field label="Spreadsheet, saved as CSV" name="file" type="file" accept=".csv,text/csv" required error={e.file} hint="Needs First name and Last name. Can also have Preferred name, Date of birth, Room, Admitted on and Facility. If any row has a problem, nothing is imported." />}</ActionForm>
);
export const MigrationForm = () => (
  <ActionForm action={askForMigration} submit="Ask for help" variant="secondary" pendingLabel="Sending…" resetOnSuccess guard={false}>{(e) => <Field label="Which system are you moving from?" name="system" required error={e.system} />}</ActionForm>
);
