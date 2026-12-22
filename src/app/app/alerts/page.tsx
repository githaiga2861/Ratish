import clsx from "clsx";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AcknowledgeForm, ResolveForm } from "@/components/clinical/forms";
import { EmptyState, PageHeader, Status } from "@/components/ui";
import { Modal } from "@/components/ui/confirm";
import { permissions, requireWorkspace } from "@/lib/session";
import { formatTime } from "@/lib/util";
export const metadata: Metadata = { title: "Alerts" };
export default async function Alerts({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const past = (await searchParams).show === "past";
  const { db, workspace } = await requireWorkspace();
  if (!(await permissions()).has("clinical.review")) notFound();
  const org = workspace.organisation_id;
  const base = db.from("clinical_alerts").select("id, severity, summary, status, resident_id, facility_id, incident_id, created_at, acknowledged_at, acknowledged_by_name, follow_up, resolved_at, resolved_by_name").eq("organisation_id", org).order("created_at", { ascending: false }).limit(200);
  const [list, people, places] = await Promise.all([past ? base.eq("status", "resolved") : base.neq("status", "resolved"), db.from("residents").select("id, first_name, last_name, preferred_name").eq("organisation_id", org).limit(1000), db.from("facilities").select("id, name, timezone").eq("organisation_id", org)]);
  if (list.error || people.error || places.error) throw new Error("Alerts query failed");
  const who = new Map(people.data.map((p) => [p.id, `${p.preferred_name ?? p.first_name} ${p.last_name}`])), place = new Map(places.data.map((p) => [p.id, p]));
  const rows = past ? list.data : [...list.data].sort((a, b) => Number(b.severity === "critical") - Number(a.severity === "critical"));
  return (<><PageHeader title="Alerts" description="Each one stays here until someone writes what was done." />
    <nav aria-label="Alerts" className="mb-4 flex gap-5">{[["", "Open"], ["?show=past", "Followed up"]].map(([href, label], i) => <Link key={label} href={`/app/alerts${href}`} aria-current={past === (i === 1) ? "true" : undefined} className={clsx("py-1.5", past === (i === 1) ? "font-semibold text-navy-900 underline underline-offset-4" : "text-slate-600")}>{label}</Link>)}</nav>
    {rows.length === 0 ? <EmptyState title={past ? "Nothing here yet" : "No open alerts"}>{past ? "Alerts move here after their follow-up is written." : "Critical notes, out-of-range vitals and incidents appear here."}</EmptyState> : <ul className="divide-y divide-slate-200 border-y border-slate-200">{rows.map((a) => { const home = place.get(a.facility_id)!, t = (x: string) => formatTime(x, home.timezone); return (
      <li key={a.id} className="flex flex-wrap items-start justify-between gap-4 py-4"><div className="min-w-0 max-w-xl"><p className="mb-1"><Status tone={past ? "success" : a.severity === "critical" ? "critical" : "warning"}>{past ? "Followed up" : a.severity === "critical" ? "Critical" : "Needs review"}</Status></p>
        <p className="font-medium text-navy-900">{a.summary}</p><p><Link className="text-blue-600 underline underline-offset-2" href={a.incident_id ? `/app/incidents/${a.incident_id}` : `/app/residents/${a.resident_id}`}>{a.resident_id ? who.get(a.resident_id) ?? "Open" : "Open the report"}</Link>, {home.name}</p><p className="text-sm text-slate-600">{t(a.created_at)}{a.acknowledged_at && `. Acknowledged by ${a.acknowledged_by_name}, ${t(a.acknowledged_at)}`}</p>
        {a.follow_up && <p className="mt-2 whitespace-pre-wrap break-words border-l-4 border-success pl-3 text-navy-900">{a.follow_up}<span className="block text-sm text-slate-600">{a.resolved_by_name}, {t(a.resolved_at)}</span></p>}</div>
        {!past && <div className="flex gap-2">{a.status === "open" && <AcknowledgeForm id={a.id} />}<Modal trigger="Write follow-up" title={a.summary}><ResolveForm id={a.id} /></Modal></div>}</li>); })}</ul>}</>);
}
