import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { IncidentForm } from "@/components/clinical/forms";
import { Alert, PageHeader } from "@/components/ui";
import { permissions, requireWorkspace } from "@/lib/session";
export const metadata: Metadata = { title: "Report an incident" };
export default async function NewIncident({ searchParams }: { searchParams: Promise<{ resident?: string }> }) {
  const { resident } = await searchParams;
  const { db, workspace } = await requireWorkspace();
  if (!(await permissions()).has("incident.create")) notFound();
  if (!workspace.writable) return <><PageHeader title="Report an incident" /><Alert tone="critical">This workspace is read-only, so write the report on paper and call anyone who must be told.</Alert></>;
  const org = workspace.organisation_id;
  const [places, person] = await Promise.all([
    db.from("facilities").select("id, name").eq("organisation_id", org).is("archived_at", null).order("name"),
    resident && /^[0-9a-f-]{36}$/.test(resident) ? db.from("residents").select("id, first_name, last_name, preferred_name").eq("id", resident).eq("organisation_id", org).maybeSingle() : null,
  ]);
  if (places.error) throw new Error("Facilities query failed");
  const p = person?.data;
  if (resident && !p) notFound();
  return <><PageHeader title={p ? `Report an incident for ${p.preferred_name ?? p.first_name} ${p.last_name}` : "Report an incident"} description={p ? undefined : "For something that involves the home itself. For a resident, start from their record."} /><div className="max-w-2xl"><IncidentForm resident={p ? { id: p.id, name: p.first_name } : undefined} facilities={places.data} /></div></>;
}
