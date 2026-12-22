import type { Metadata } from "next";
import { None, Section } from "@/components/app/kit";
import { Button, Field, PageHeader, Table } from "@/components/ui";
import { incidentKinds } from "@/lib/clinical";
import { doseOutcomes, payerTypes, today, usd } from "@/lib/labels";
import { formatDate } from "@/lib/util";
import { load, must } from "@/server/load";
import { kinds } from "./export/kinds";
export const metadata: Metadata = { title: "Reports" };
interface R { doses: Record<string, number>; missed: number; as_needed: number; incidents: Record<string, number>; vitals_out: number; tasks: Record<string, number>; admissions: number; discharges: number; hours: number; income: Record<string, number> }
const ok = (d?: string) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
export default async function Reports({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const { db, org, places, can } = await load("report.read"), q = await searchParams, day = today(places[0]?.timezone ?? "America/Los_Angeles"), from = ok(q.from) ? q.from! : `${day.slice(0, 7)}-01`, to = ok(q.to) ? q.to! : day;
  const [sum, home] = await Promise.all([db.rpc("report_summary", { p_org: org, p_from: from, p_to: to }), db.rpc("workspace_summary", { p_org: org }).single<{ residents: number; beds: number }>()]), r = sum.data as R | null, short = Date.parse(to) - Date.parse(from) <= 31 * 864e5, h = must(home);
  const total = r ? Object.entries(r.doses).filter(([k]) => k !== "away").reduce((n, [, v]) => n + v, 0) + r.missed : 0, on = r ? (r.doses.given ?? 0) + (r.doses.self_given ?? 0) : 0;
  const table = (label: string, rows: [string, string | number][], value = "Count") => rows.length ? <Table label={label} head={[label, value]}>{rows.map(([k, v]) => <tr key={k}><td>{k}</td><td className="tabular-nums">{v}</td></tr>)}</Table> : <None>Nothing in these dates.</None>;
  return (<><PageHeader title="Reports" description={`${formatDate(from)} to ${formatDate(to)}. Counted from the records you can see.`} />
    <form className="mb-8 flex flex-wrap items-end gap-4 print:hidden"><Field mark={false} label="From" name="from" type="date" defaultValue={from} /><Field mark={false} label="To" name="to" type="date" defaultValue={to} /><Button type="submit" variant="secondary">Show</Button></form>
    {!r ? <None>Choose dates no more than a year apart, with the first one earlier.</None> : <>
      <Section title="Occupancy"><p>{h.residents} residents now{h.beds > 0 && `, ${Math.round((h.residents / h.beds) * 100)}% of ${h.beds} licensed beds`}. {r.admissions} admitted and {r.discharges} left in these dates.</p></Section>
      <Section title="Medication outcomes" note={short ? (total ? `${Math.round((on / total) * 100)}% of scheduled doses were given on time.` : undefined) : "Choose a month or less to count doses that were never charted."}>{table("Scheduled doses", [...Object.entries(r.doses).map(([k, v]): [string, number] => [k === "given" ? "Given on time" : k === "late" ? "Given late or early" : doseOutcomes[k as keyof typeof doseOutcomes], v]), ...(short && r.missed ? [["Never charted", r.missed] as [string, number]] : []), ...(r.as_needed ? [["As needed", r.as_needed] as [string, number]] : [])])}</Section>
      <Section title="Incidents">{table("Incidents", Object.entries(r.incidents).map(([k, v]) => [incidentKinds[k as keyof typeof incidentKinds] ?? k, v]))}</Section>
      <Section title="Care">{table("Care", [["Tasks done", r.tasks.done ?? 0], ["Tasks not done", r.tasks.not_done ?? 0], ["Vitals outside limits", r.vitals_out], ["Staff hours", r.hours]])}</Section>
      {can.has("billing.manage") && <Section title="Payments received">{table("Payer", Object.entries(r.income).map(([k, v]) => [payerTypes[k as keyof typeof payerTypes], usd(v)]), "Amount")}</Section>}
      <Section title="Spreadsheets" note="Each download is written to the audit log."><ul className="flex flex-wrap gap-x-6 gap-y-2">{Object.entries(kinds).filter(([, k]) => can.has(k.need)).map(([k, x]) => <li key={k}><a className="text-blue-600 underline underline-offset-2" href={`/app/reports/export?kind=${k}&from=${from}&to=${to}`}>{x.label}</a></li>)}</ul></Section></>}</>);
}
