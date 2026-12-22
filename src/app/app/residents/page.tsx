import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader, Status, Table } from "@/components/ui";
import { Modal } from "@/components/ui/confirm";
import { residentStatuses } from "@/lib/clinical";
import { requireWorkspace } from "@/lib/session";
import { formatDate } from "@/lib/util";
import { ResidentForm, ResidentImportForm } from "./form";

export const metadata: Metadata = { title: "Residents" };

export default async function Residents() {
  const { db, workspace } = await requireWorkspace();
  const org = workspace.organisation_id;
  const [residents, facilities] = await Promise.all([
    db.from("residents").select("id, first_name, last_name, preferred_name, room, status, admitted_on, facility_id").eq("organisation_id", org).order("last_name").limit(200),
    db.from("facilities").select("id, name").eq("organisation_id", org).is("archived_at", null).order("name"),
  ]);
  if (residents.error || facilities.error) throw new Error("Residents query failed");
  const place = new Map(facilities.data.map((f) => [f.id, f.name as string]));
  return (
    <>
      <PageHeader title="Residents" description={workspace.role_key === "caregiver" ? "Residents assigned to you." : "Residents in the facilities you can access."}>
        {["org_admin", "facility_manager"].includes(workspace.role_key) && workspace.writable && facilities.data.length > 0 && <div className="flex flex-wrap gap-2"><Modal trigger="Import" title="Import residents"><ResidentImportForm /></Modal><Modal trigger="Add resident" title="Add a resident" variant="primary"><ResidentForm facilities={facilities.data} /></Modal></div>}
      </PageHeader>
      {residents.data.length === 0 ? <EmptyState title="No residents to show">{workspace.role_key === "caregiver" ? "Your manager assigns residents to you." : "Add residents one at a time, or import a spreadsheet."}</EmptyState> : (
        <Table label="Residents" head={["Resident", "Facility", "Room", "Status", "Admitted"]}>
          {residents.data.map((r) => { const [tone, text] = residentStatuses[r.status]!; return <tr key={r.id}><td><Link className="text-blue-600 underline underline-offset-2" href={`/app/residents/${r.id}`}>{r.last_name}, {r.preferred_name ?? r.first_name}</Link></td><td>{place.get(r.facility_id) ?? "Unknown"}</td><td>{r.room ?? "Not set"}</td><td><Status tone={tone}>{text}</Status></td><td>{formatDate(r.admitted_on)}</td></tr>; })}
        </Table>
      )}
    </>
  );
}
