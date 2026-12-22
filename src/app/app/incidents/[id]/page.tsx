import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CloseForm, NoticeForm, ReportNow, ReviewForm } from "@/components/clinical/forms";
import { Alert, Status } from "@/components/ui";
import { Modal } from "@/components/ui/confirm";
import { incidentKinds, injuries, methods, parties, urgentKinds } from "@/lib/clinical";
import { permissions, requireWorkspace } from "@/lib/session";
import { formatDate, formatTime } from "@/lib/util";
export const metadata: Metadata = { title: "Incident report" };
type Notice = { id: string; party: keyof typeof parties; outcome: string; person: string | null; method: keyof typeof methods | null; notified_at: string | null; reason: string | null; recorded_by_name: string };

export default async function Incident({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const { id } = await params;
  const { db, workspace } = await requireWorkspace();
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const { data: i, error } = await db.from("incidents").select("*").eq("id", id).eq("organisation_id", workspace.organisation_id).maybeSingle();
  if (error) throw new Error("Incident query failed");
  if (!i) notFound();
  const kind = i.kind as keyof typeof incidentKinds, can = await permissions();
  const [required, notices, place, person] = await Promise.all([
    db.rpc("incident_requirements", { p_kind: kind, p_has_resident: i.resident_id !== null }),
    db.from("incident_notices").select("id, party, outcome, person, method, notified_at, reason, recorded_by_name").eq("incident_id", id).order("created_at"),
    db.from("facilities").select("name, timezone").eq("id", i.facility_id).single<{ name: string; timezone: string }>(),
    i.resident_id ? db.from("residents").select("id, first_name, last_name, preferred_name").eq("id", i.resident_id).maybeSingle() : null,
  ]);
  if (required.error || notices.error || place.error) throw new Error("Incident query failed");
  const tz = place.data.timezone, open = i.status === "open", edit = open && workspace.writable, manage = can.has("incident.manage"), told = notices.data as Notice[];
  const needs = required.data as { party: keyof typeof parties; must_notify: boolean }[];
  const done = (p: string, must: boolean) => told.some((n) => n.party === p && (n.outcome === "notified" || !must));
  const left = needs.filter((n) => !done(n.party, n.must_notify)).length;
  const line = (n: Notice) => <p key={n.id} className="text-slate-600">{n.outcome === "notified" ? `${n.person ? `${n.person}, ` : ""}${methods[n.method!].toLowerCase()}, ${formatTime(n.notified_at!, tz)}` : `Not needed: ${n.reason}`}. Recorded by {n.recorded_by_name}.</p>;
  const who = person?.data;
  const facts: [string, React.ReactNode][] = [["Resident", who ? <Link key="r" className="text-blue-600 underline underline-offset-2" href={`/app/residents/${who.id}`}>{who.preferred_name ?? who.first_name} {who.last_name}</Link> : i.resident_id ? "Not in your list" : "The home itself"], ["When", formatTime(i.occurred_at, tz)], ["Where", `${i.place}, ${place.data.name}`], ["Injury", injuries[i.injury as keyof typeof injuries]], ["What happened", i.description], ["Done right away", i.immediate_action], ["Treatment", i.treatment ?? "None recorded"], ["Witnesses", i.witnesses ?? "None recorded"], ["Signed by", `${i.author_name}, ${formatTime(i.created_at, tz)}`]];
  return (
    <div className="max-w-3xl">
      <header className="mb-6 flex flex-wrap items-center gap-3"><h1 className="text-2xl">{incidentKinds[kind]}</h1><Status tone={open ? "warning" : "success"}>{open ? "Open" : "Closed"}</Status></header>
      <div className="mb-6 space-y-3 empty:hidden">{(await searchParams).new && <Alert tone="success">Report submitted and signed. {left > 0 && "Now record who has been told."}</Alert>}{open && urgentKinds.includes(kind) && !done("dshs", true) && <ReportNow />}</div>
      <dl className="divide-y divide-slate-200 border-y border-slate-200">{facts.map(([k, v]) => <div key={k} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr]"><dt className="text-slate-600">{k}</dt><dd className="whitespace-pre-wrap break-words text-navy-900">{v}</dd></div>)}</dl>
      <section className="mt-10"><h2 className="mb-1 text-lg">Who has been told</h2><p className="mb-4 text-slate-600">Based on Washington rules for adult family homes. {left === 0 ? "Everything is recorded." : `${left} still to record.`}</p>
        <ul className="divide-y divide-slate-200 border-y border-slate-200">{needs.map((n) => { const ok = done(n.party, n.must_notify); return <li key={n.party} className="flex items-start justify-between gap-4 py-3"><div><p className="flex flex-wrap items-center gap-2 font-medium text-navy-900">{parties[n.party]}<Status tone={ok ? "success" : n.must_notify ? "critical" : "warning"}>{ok ? "Recorded" : n.must_notify ? "Required" : "To record"}</Status></p>{told.filter((x) => x.party === n.party).map(line)}</div>{edit && <Modal trigger={ok ? "Add" : "Record"} title={parties[n.party]}><NoticeForm incident={id} party={n.party} must={n.must_notify} /></Modal>}</li>; })}</ul></section>
      {(manage || !open) && <section className="mt-10"><h2 className="mb-4 text-lg">Review</h2>{edit && manage ? <><ReviewForm incident={id} initial={i} /><div className="mt-8 border-t border-slate-200 pt-6"><p className="mb-4">Closing signs the review with your name and locks the whole report.</p><CloseForm incident={id} /></div></>
        : <dl className="divide-y divide-slate-200 border-y border-slate-200">{([["Investigation", i.investigation], ["Root cause", i.root_cause], ["Corrective action", i.corrective_action], ["Who will do it", i.corrective_owner], ["Due", i.corrective_due && formatDate(i.corrective_due)], ...(!open ? [["Closed by", `${i.closed_by_name}, ${formatTime(i.closed_at, tz)}`]] : [])] as [string, string | null][]).map(([k, v]) => <div key={k} className="grid gap-1 py-3 sm:grid-cols-[11rem_1fr]"><dt className="text-slate-600">{k}</dt><dd className="whitespace-pre-wrap break-words text-navy-900">{v ?? "Not recorded"}</dd></div>)}</dl>}</section>}
    </div>
  );
}
