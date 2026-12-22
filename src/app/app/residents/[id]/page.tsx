import clsx from "clsx";
import type { Metadata } from "next";
import Link from "next/link";
import { AmendForm, NoteForm, VitalsForm, VoidForm, type VitalType } from "@/components/clinical/forms";
import { EmptyState, Status } from "@/components/ui";
import { Modal } from "@/components/ui/confirm";
import { LinkButton } from "@/components/ui/link-button";
import { flags, flagTone, incidentKinds, shifts } from "@/lib/clinical";
import { openResident } from "@/lib/resident";
import { permissions } from "@/lib/session";
import { formatTime } from "@/lib/util";
export const metadata: Metadata = { title: "Resident" };

type Base = { id: string; at: string; author: string; created_at: string };
type Entry = Base & ({ kind: "note"; data: { flag: keyof typeof flags; shift: keyof typeof shifts; body: string; amendments: { id: string; body: string; flag: keyof typeof flags; reason: string; author: string; at: string }[] } }
  | { kind: "vitals"; data: { note: string | null; void_reason: string | null; voided_by: string | null; author_id: string; readings: { key: string; name: string; unit: string; value: number; out: boolean }[] } }
  | { kind: "incident"; data: { kind: keyof typeof incidentKinds; status: string; description: string } });
const LATE = 12 * 3600_000;
const views = { "": "Everything", note: "Notes", vitals: "Vitals", incident: "Incidents" };

export default async function Timeline({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ show?: string; before?: string }> }) {
  const { id } = await params, { show = "", before } = await searchParams;
  const { db, workspace, resident: r, facility, open } = await openResident(id);
  const can = await permissions(), kind = show in views && show ? show : null, tz = facility.timezone;
  const from = before && !Number.isNaN(Date.parse(before)) ? new Date(before).toISOString() : undefined;
  const [line, types, me] = await Promise.all([
    db.rpc("resident_timeline", { p_resident: id, ...(kind && { p_kind: kind }), ...(from && { p_before: from }) }),
    db.from("vital_types").select("key, name, unit, common").order("position"),
    db.auth.getUser(),
  ]);
  if (line.error || types.error) throw new Error("Timeline query failed");
  const entries = (line.data as Entry[]).slice(0, 50), more = line.data.length > 50;
  const write = workspace.writable && open;
  return (
    <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <section className="order-2 min-w-0 xl:order-1">
        <div className="mb-4 flex flex-wrap gap-x-5 gap-y-1">{Object.entries(views).map(([k, label]) => <Link key={k} href={k ? `?show=${k}` : "?"} aria-current={(kind ?? "") === k ? "true" : undefined} className={clsx("py-1.5", (kind ?? "") === k ? "font-semibold text-navy-900 underline underline-offset-4" : "text-slate-600 hover:text-navy-900")}>{label}</Link>)}</div>
        {entries.length === 0 ? <EmptyState title="Nothing recorded yet">Notes, vitals and incidents appear here, newest first.</EmptyState> : (
          <ol className="divide-y divide-slate-200 border-y border-slate-200">{entries.map((e) => (
            <li key={e.id} className="py-4">
              <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                {e.kind === "note" && <><Status tone={flagTone[e.data.flag]!}>{flags[e.data.flag]}</Status><span className="font-medium text-navy-900">Progress note, {shifts[e.data.shift].toLowerCase()} shift</span></>}
                {e.kind === "vitals" && <>{e.data.void_reason ? <Status tone="neutral">Entered by mistake</Status> : e.data.readings.some((v) => v.out) && <Status tone="warning">Outside limits</Status>}<span className="font-medium text-navy-900">Vitals</span></>}
                {e.kind === "incident" && <><Status tone={e.data.status === "open" ? "warning" : "success"}>{e.data.status === "open" ? "Open" : "Closed"}</Status><Link className="font-medium text-blue-600 underline underline-offset-2" href={`/app/incidents/${e.id}`}>Incident: {incidentKinds[e.data.kind].toLowerCase()}</Link></>}
              </div>
              {e.kind === "note" && <p className="whitespace-pre-wrap break-words text-navy-900">{e.data.body}</p>}
              {e.kind === "incident" && <p className="line-clamp-3 break-words">{e.data.description}</p>}
              {e.kind === "vitals" && <><ul className={clsx("flex flex-wrap gap-x-6 gap-y-1", e.data.void_reason && "line-through opacity-70")}>{e.data.readings.map((v) => <li key={v.key}>{v.name} <strong className={v.out && !e.data.void_reason ? "text-warning" : "text-navy-900"}>{v.value} {v.unit}</strong>{v.out && <span className="sr-only"> (outside limits)</span>}</li>)}</ul>{e.data.note && <p className="mt-1">{e.data.note}</p>}{e.data.void_reason && <p className="mt-1 text-slate-600">{e.data.void_reason}. Marked by {e.data.voided_by}.</p>}</>}
              {e.kind === "note" && e.data.amendments.map((a) => <div key={a.id} className="mt-3 border-l-4 border-blue-500 pl-3"><p className="text-sm font-medium text-navy-900">Amended by {a.author}, {formatTime(a.at, tz)}. Reason: {a.reason}</p><p className="whitespace-pre-wrap break-words text-navy-900">{a.body}</p>{a.flag !== e.data.flag && <Status tone={flagTone[a.flag]!}>{flags[a.flag]}</Status>}</div>)}
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-slate-600">{formatTime(e.at, tz)}. {e.author}{Date.parse(e.created_at) - Date.parse(e.at) > LATE && <>. Late entry, written {formatTime(e.created_at, tz)}</>}</p>
                {workspace.writable && e.kind === "note" && can.has("note.create") && <Modal trigger="Amend" title="Amend this note" variant="quiet"><AmendForm resident={id} note={e.id} body={e.data.amendments.at(-1)?.body ?? e.data.body} flag={e.data.amendments.at(-1)?.flag ?? e.data.flag} /></Modal>}
                {workspace.writable && e.kind === "vitals" && !e.data.void_reason && (can.has("clinical.review") || e.data.author_id === me.data.user?.id) && <Modal trigger="Entered by mistake" title="Mark these vitals as a mistake?" variant="quiet"><p className="mb-5">They stay in the record, struck out, and any alert they raised is closed.</p><VoidForm set={e.id} /></Modal>}
              </div>
            </li>))}</ol>)}
        {more && <p className="mt-4"><Link className="font-medium text-blue-600 underline underline-offset-4" href={`?${new URLSearchParams({ ...(kind && { show: kind }), before: entries.at(-1)!.at })}`}>Older entries</Link></p>}
      </section>
      {write && can.has("note.create") && (
        <aside className="order-1 xl:order-2">
          <h2 className="mb-4 text-lg">New progress note</h2><NoteForm resident={id} user={me.data.user?.id ?? ""} />
          <div className="mt-6 flex flex-wrap gap-2 border-t border-slate-200 pt-5">
            {can.has("vital.record") && <Modal trigger="Record vitals" title={`Vitals for ${r.preferred_name ?? r.first_name}`}><VitalsForm resident={id} types={types.data as VitalType[]} /></Modal>}
            {can.has("incident.create") && <LinkButton variant="secondary" className="!min-h-10 !px-4 !text-sm" href={`/app/incidents/new?resident=${id}`}>Report an incident</LinkButton>}
          </div>
        </aside>)}
    </div>
  );
}
