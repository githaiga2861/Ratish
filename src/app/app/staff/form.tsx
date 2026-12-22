"use client";
import { useState } from "react";
import { Field } from "@/components/ui";
import { ActionForm } from "@/components/ui/action-form";
import { inviteRoles } from "@/lib/options";
import { inviteMany, invitePerson, revokeInvitation, setMemberStatus } from "../actions";

export function MemberStatusForm({ id, status }: { id: string; status: "active" | "deactivated" }) {
  const off = status === "deactivated";
  return (
    <ActionForm action={setMemberStatus} submit={off ? "Deactivate" : "Restore access"} variant={off ? "danger" : "primary"} guard={false}>
      {() => <><input type="hidden" name="id" value={id} /><input type="hidden" name="status" value={status} /></>}
    </ActionForm>
  );
}

export function InviteForm({ facilities }: { facilities: { id: string; name: string }[] }) {
  const [role, setRole] = useState("caregiver");
  const [all, setAll] = useState(true);
  const whole = role === "org_admin" || role === "billing_admin";
  return (
    <div onReset={() => { setRole("caregiver"); setAll(true); }} onChange={(e) => { const t: EventTarget = e.target; if (t instanceof HTMLSelectElement && t.name === "role") setRole(t.value); }}>
      <ActionForm action={invitePerson} submit="Send invitation" pendingLabel="Inviting…" resetOnSuccess>{(e) => <>
        <Field label="Email" name="email" type="email" required error={e.email} />
        <Field label="Role" name="role" options={inviteRoles} required error={e.role} />
        {whole || facilities.length < 2 ? <input type="hidden" name="all" value="on" /> : (
          <fieldset><legend className="mb-1 text-sm font-medium text-navy-900">Facilities</legend>
            <label className="flex min-h-10 items-center gap-2"><input type="checkbox" name="all" checked={all} onChange={(x) => setAll(x.target.checked)} />All, including ones you add later</label>
            {!all && facilities.map((f) => <label key={f.id} className="flex min-h-10 items-center gap-2 pl-6"><input type="checkbox" name="facility" value={f.id} />{f.name}</label>)}
            {e.facility && <p className="text-sm font-medium text-critical">{e.facility}</p>}
          </fieldset>)}
        {role === "licensor" && <Field label="Last day of access" name="access_until" type="date" required error={e.access_until} />}
      </>}</ActionForm>
    </div>
  );
}
export const BulkInviteForm = () => (
  <ActionForm action={inviteMany} submit="Send invitations" pendingLabel="Inviting…">{(e) => <Field label="Spreadsheet, saved as CSV" name="file" type="file" accept=".csv,text/csv" required error={e.file} hint="Use the headings Email, Role and Facility. Leave Facility empty to give access to all of them." />}</ActionForm>
);
export const RevokeForm = ({ id }: { id: string }) => <ActionForm action={revokeInvitation} submit="Withdraw invitation" variant="danger" guard={false}>{() => <input type="hidden" name="id" value={id} />}</ActionForm>;
