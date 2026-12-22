import type { Metadata } from "next";
import { EmptyState, PageHeader, Status, Table } from "@/components/ui";
import { Modal } from "@/components/ui/confirm";
import { requirePlatformAdmin } from "@/lib/session";
import { supabase } from "@/lib/supabase/server";
import { formatTime } from "@/lib/util";
import { LeadStatusForm } from "../form";
export const metadata: Metadata = { title: "Website requests" };
type Lead = { id: string; kind: string; name: string | null; email: string; details: Record<string, unknown>; status: string; created_at: string };
const labels: Record<string, string> = { trial: "Free trial", demo: "Demo", contact: "Message", newsletter: "Newsletter", migration: "Move records" };
export default async function Requests() {
  await requirePlatformAdmin();
  const { data, error } = await (await supabase()).rpc("platform_leads");
  if (error) throw new Error("Requests query failed");
  const leads = data as Lead[];
  return (<><PageHeader title="Website requests" description="Trial, demo and contact requests, newest first." />
    {leads.length === 0 ? <EmptyState title="No requests yet">They appear here as soon as someone sends a form on the website.</EmptyState> : (
      <Table label="Website requests" head={["From", "Request", "Received", "Status", "Open"]}>{leads.map((l) => <tr key={l.id}><td>{l.name ?? l.email}{l.name && <span className="block font-normal text-slate-500">{l.email}</span>}</td><td>{labels[l.kind]}</td><td className="whitespace-nowrap">{formatTime(l.created_at, "America/Los_Angeles")}</td><td><Status tone={l.status === "new" ? "info" : l.status === "contacted" ? "success" : "neutral"}>{l.status === "new" ? "New" : l.status === "contacted" ? "Contacted" : "Closed"}</Status></td>
        <td><Modal trigger="Open" title={`${labels[l.kind]} from ${l.name ?? l.email}`}><dl className="mb-6 space-y-2"><div><dt className="text-slate-500">Email</dt><dd>{l.email}</dd></div>{Object.entries(l.details).filter(([, v]) => v !== null).map(([k, v]) => <div key={k}><dt className="capitalize text-slate-500">{k.replaceAll("_", " ").replace("organisation", "organization")}</dt><dd className="whitespace-pre-wrap break-words">{String(v).replaceAll("_", " ")}</dd></div>)}</dl><LeadStatusForm id={l.id} status={l.status} /></Modal></td></tr>)}</Table>)}</>);
}
