import type { Metadata } from "next";
import Link from "next/link";
import { LimitForm, VitalsForm, type VitalType } from "@/components/clinical/forms";
import { VitalChart, type Series } from "@/components/clinical/vital-chart";
import { EmptyState, Table } from "@/components/ui";
import { Modal } from "@/components/ui/confirm";
import { openResident } from "@/lib/resident";
import { permissions } from "@/lib/session";
import { formatTime } from "@/lib/util";
export const metadata: Metadata = { title: "Vitals" };
type Type = VitalType & { low: number | null; high: number | null };
type Reading = { id: string; at: string; author: string; data: { void_reason: string | null; readings: { key: string; value: number; out: boolean }[] } };
const COLORS = ["#2F6FED", "#0FA3A3"];

export default async function Vitals({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string }> }) {
  const { id } = await params, { v } = await searchParams;
  const { db, workspace, facility, open } = await openResident(id);
  const can = await permissions(), tz = facility.timezone;
  const [types, own, line] = await Promise.all([
    db.from("vital_types").select("key, name, unit, common, low, high").order("position"),
    db.from("vital_limits").select("vital_key, low, high, set_by_name").eq("resident_id", id),
    db.rpc("resident_timeline", { p_resident: id, p_kind: "vitals" }),
  ]);
  if (types.error || own.error || line.error) throw new Error("Vitals query failed");
  const all = types.data as Type[], mine = new Map(own.data.map((l) => [l.vital_key as string, l as { low: number | null; high: number | null; set_by_name: string }]));
  const sets = (line.data as Reading[]).filter((s) => !s.data.void_reason);
  const has = new Set(sets.flatMap((s) => s.data.readings.map((r) => r.key)));
  const recorded = all.filter((t) => has.has(t.key) && t.key !== "diastolic");
  const chosen = recorded.find((t) => t.key === v) ?? recorded[0];
  const keys = chosen?.key === "systolic" ? ["systolic", "diastolic"] : chosen ? [chosen.key] : [];
  const series: Series[] = keys.map((k, i) => ({ name: k === "systolic" ? "Systolic" : k === "diastolic" ? "Diastolic" : chosen!.name, color: COLORS[i]!,
    points: sets.flatMap((s) => { const r = s.data.readings.find((x) => x.key === k); return r ? [{ t: Date.parse(s.at), label: formatTime(s.at, tz), v: r.value }] : []; }).reverse() }));
  const limit = chosen && (mine.get(chosen.key) ?? chosen);
  const range = (l: { low: number | null; high: number | null }) => l.low !== null && l.high !== null ? `${l.low} to ${l.high}` : l.low !== null ? `${l.low} or more` : l.high !== null ? `${l.high} or less` : "No limits";
  return (
    <>
      {workspace.writable && open && can.has("vital.record") && <div className="mb-6"><Modal trigger="Record vitals" title="Record vitals" variant="primary"><VitalsForm resident={id} types={all} /></Modal></div>}
      {!chosen ? <EmptyState title="No vitals yet">Record the first set to start the chart.</EmptyState> : <>
        <nav aria-label="Vital" className="mb-4 flex flex-wrap gap-x-5 gap-y-1">{recorded.map((t) => <Link key={t.key} href={`?v=${t.key}`} aria-current={t.key === chosen.key ? "true" : undefined} className={t.key === chosen.key ? "py-1.5 font-semibold text-navy-900 underline underline-offset-4" : "py-1.5 text-slate-600 hover:text-navy-900"}>{t.key === "systolic" ? "Blood pressure" : t.name}</Link>)}</nav>
        <VitalChart title={chosen.key === "systolic" ? "Blood pressure" : chosen.name} unit={chosen.unit} series={series} low={chosen.key === "systolic" ? null : limit!.low} high={chosen.key === "systolic" ? null : limit!.high} />
        <div className="mt-6"><Table label="Readings" head={["Taken", chosen.key === "systolic" ? "Blood pressure" : chosen.name, "Limits", "By"]}>{sets.filter((s) => s.data.readings.some((r) => r.key === chosen.key)).map((s) => { const rs = keys.map((k) => s.data.readings.find((r) => r.key === k)!); return <tr key={s.id}><td className="whitespace-nowrap">{formatTime(s.at, tz)}</td><td>{rs.map((r) => r.value).join("/")} {chosen.unit}</td><td>{rs.some((r) => r.out) ? <strong className="text-warning">Outside</strong> : "Within"}</td><td>{s.author}</td></tr>; })}</Table></div></>}
      <section className="mt-10"><h2 className="mb-1 text-lg">Alert limits</h2><p className="mb-4 max-w-2xl text-slate-600">A reading outside these alerts the nurse and administrator. Starting limits are general, so a nurse should set each resident’s own.</p>
        <Table label="Alert limits" head={["Vital", "Alert outside", "Set by", ...(can.has("clinical.review") && workspace.writable ? ["Change"] : [])]}>{all.filter((t) => t.common || mine.has(t.key) || has.has(t.key)).map((t) => { const l = mine.get(t.key); return <tr key={t.key}><td>{t.name}</td><td>{range(l ?? t)}{(l ?? t).low !== null || (l ?? t).high !== null ? ` ${t.unit}` : ""}</td><td>{l?.set_by_name ?? "Starting limit"}</td>{can.has("clinical.review") && workspace.writable && <td><Modal trigger="Change" title={`Limits for ${t.name.toLowerCase()}`}><LimitForm resident={id} vital={t.key} unit={t.unit} low={(l ?? t).low} high={(l ?? t).high} /></Modal></td>}</tr>; })}</Table></section>
    </>
  );
}
