"use client";
import { Field } from "@/components/ui";
import { ActionForm } from "@/components/ui/action-form";
import { documents } from "@/lib/options";
import { saveHours, saveProfile, saveRules, saveSetup } from "../actions";

type Errors = Record<string, string>;
export interface Hours { day_start: string; evening_start: string | null; night_start: string; med_pass_times: string[] }
export interface Rules { note_expectation: string; idle_timeout_minutes: number; required_documents: string[] }
const hm = (t: string | null) => t?.slice(0, 5) ?? "";

export function ProfileForm({ initial, next }: { initial: Record<string, unknown>; next?: string }) {
  const v = (k: string) => (initial[k] as string | null) ?? "";
  return (
    <ActionForm action={saveProfile} submit={next ? "Save and continue" : "Save details"}>{(e) => <>
      {next && <input type="hidden" name="next" value={next} />}
      <Field label="Legal name" name="legal_name" hint="As it appears on your license." required defaultValue={v("legal_name")} error={e.legal_name} />
      <Field label="NPI" name="npi" inputMode="numeric" defaultValue={v("npi")} error={e.npi} />
      <Field label="Street address" name="address_line1" defaultValue={v("address_line1")} error={e.address_line1} />
      <div className="grid gap-5 sm:grid-cols-2"><Field label="City" name="city" defaultValue={v("city")} error={e.city} /><Field label="ZIP" name="postal_code" defaultValue={v("postal_code")} error={e.postal_code} /></div>
    </>}</ActionForm>
  );
}
const HoursFields = ({ hours, e }: { hours: Hours; e: Errors }) => <>
  <div className="grid gap-4 sm:grid-cols-3"><Field label="Day starts" name="day_start" type="time" required defaultValue={hm(hours.day_start)} error={e.day_start} /><Field label="Evening starts" name="evening_start" type="time" defaultValue={hm(hours.evening_start)} error={e.evening_start} /><Field label="Night starts" name="night_start" type="time" required defaultValue={hm(hours.night_start)} error={e.night_start} /></div>
  <p className="!mt-2 text-sm text-slate-500">Clear the evening time if you run two shifts.</p>
  <Field label="Medication times" name="med_pass_times" required defaultValue={hours.med_pass_times.map(hm).join(", ")} hint="24-hour times, separated by commas." error={e.med_pass_times} />
</>;
const RulesFields = ({ rules, e }: { rules: Rules; e: Errors }) => <>
  <Field label="Progress notes to expect" name="note_expectation" required options={{ per_shift: "One per resident, each shift", per_day: "One per resident, each day" }} defaultValue={rules.note_expectation} hint="Used for reminders only. Staff can always add as many notes as they need." error={e.note_expectation} />
  <fieldset><legend className="mb-1 text-sm font-medium text-navy-900">Documents every resident needs</legend>{Object.entries(documents).map(([k, label]) => <label key={k} className="flex min-h-10 items-center gap-2.5"><input type="checkbox" name="required_documents" value={k} defaultChecked={rules.required_documents.includes(k)} />{label}</label>)}</fieldset>
  <Field label="Sign out after inactivity, in minutes" name="idle_timeout_minutes" inputMode="numeric" required defaultValue={rules.idle_timeout_minutes} error={e.idle_timeout_minutes} />
</>;
export const HoursForm = ({ hours, facility }: { hours: Hours; facility: string }) => <ActionForm action={saveHours} submit="Save hours">{(e) => <><input type="hidden" name="facility_id" value={facility} /><HoursFields hours={hours} e={e} /></>}</ActionForm>;
export const RulesForm = ({ rules }: { rules: Rules }) => <ActionForm action={saveRules} submit="Save rules">{(e) => <RulesFields rules={rules} e={e} />}</ActionForm>;
export const SetupForm = ({ hours, rules }: { hours: Hours; rules: Rules }) => <ActionForm action={saveSetup} submit="Save and finish">{(e) => <><input type="hidden" name="next" value="/app" /><HoursFields hours={hours} e={e} /><RulesFields rules={rules} e={e} /></>}</ActionForm>;
