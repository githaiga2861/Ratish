import type { Metadata } from "next";
import { EmptyState, PageHeader, Table } from "@/components/ui";
import { Modal } from "@/components/ui/confirm";
import { requireWorkspace } from "@/lib/session";
import { timezones } from "@/lib/options";
import { FacilityForm } from "./form";

export const metadata: Metadata = { title: "Facilities" };

export default async function Facilities() {
  const { db, workspace } = await requireWorkspace();
  const { data, error } = await db.from("facilities").select("id, name, licence_number, capacity, city, state, timezone").eq("organisation_id", workspace.organisation_id).is("archived_at", null).order("name").limit(200);
  if (error) throw new Error("Facilities query failed");
  const zones: Record<string, string> = timezones;
  return (
    <>
      <PageHeader title="Facilities" description="The homes and locations you can access.">
        {workspace.role_key === "org_admin" && workspace.writable && <Modal trigger="Add facility" title="Add a facility" variant="primary"><FacilityForm /></Modal>}
      </PageHeader>
      {data.length === 0 ? <EmptyState title="No facilities yet">{workspace.role_key === "org_admin" ? "Add your first home to start setting up residents and staff." : "Ask your administrator to give you access to one."}</EmptyState> : (
        <Table label="Facilities" head={["Name", "License number", "Licensed beds", "Location", "Time zone"]}>
          {data.map((f) => <tr key={f.id}><td>{f.name}</td><td>{f.licence_number ?? "Not set"}</td><td>{f.capacity}</td><td>{[f.city, f.state].filter(Boolean).join(", ")}</td><td>{zones[f.timezone] ?? f.timezone}</td></tr>)}
        </Table>
      )}
    </>
  );
}
