import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader, Status, Table } from "@/components/ui";
import { LinkButton } from "@/components/ui/link-button";
import { incidentKinds } from "@/lib/clinical";
import { permissions, requireWorkspace } from "@/lib/session";
import { formatTime } from "@/lib/util";
export const metadata: Metadata = { title: "Incidents" };
export default async function Incidents() {
  const { db, workspace } = await requireWorkspace();
  const org = workspace.organisation_id, can = await permissions();
  const [list, people, places] = await Promise.all([
    db.from("incidents").select("id, kind, occurred_at, status, resident_id, facility_id, author_name").eq("organisation_id", org).order("occurred_at", { ascending: false }).limit(200),
    db.from("residents").select("id, first_name, last_name, preferred_name").eq("organisation_id", org).limit(1000),
    db.from("facilities").select("id, name, timezone").eq("organisation_id", org),
  ]);
  if (list.error || people.error || places.error) throw new Error("Incidents query failed");
  const who = new Map(people.data.map((p) => [p.id, `${p.preferred_name ?? p.first_name} ${p.last_name}`])), place = new Map(places.data.map((p) => [p.id, p]));
  return (<><PageHeader title="Incidents" description={can.has("incident.read") ? "Falls, injuries and other events, newest first." : "The incidents you reported."}>{can.has("incident.create") && workspace.writable && <LinkButton className="!min-h-10" href="/app/incidents/new">Report an incident</LinkButton>}</PageHeader>
    {list.data.length === 0 ? <EmptyState title="No incidents recorded">Reports appear here as soon as they are submitted.</EmptyState> : <Table label="Incidents" head={["Incident", "Resident", "When", "Reported by", "Status"]}>{list.data.map((i) => <tr key={i.id}><td><Link className="text-blue-600 underline underline-offset-2" href={`/app/incidents/${i.id}`}>{incidentKinds[i.kind as keyof typeof incidentKinds]}</Link></td><td>{i.resident_id ? who.get(i.resident_id) ?? "Not in your list" : place.get(i.facility_id)?.name}</td><td className="whitespace-nowrap">{formatTime(i.occurred_at, place.get(i.facility_id)!.timezone)}</td><td>{i.author_name}</td><td><Status tone={i.status === "open" ? "warning" : "success"}>{i.status === "open" ? "Open" : "Closed"}</Status></td></tr>)}</Table>}</>);
}
