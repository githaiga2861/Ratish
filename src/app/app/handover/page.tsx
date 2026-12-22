import type { Metadata } from "next";
import { List, None, Pop, Row, Section, Tabs, Tap } from "@/components/app/kit";
import { EmptyState, PageHeader, Status } from "@/components/ui";
import { shifts } from "@/lib/labels";
import { formatDate, formatTime } from "@/lib/util";
import { load, must } from "@/server/load";
export const metadata: Metadata = { title: "Handover" };
type Item = { who: string | null; text: string; flag?: string };
interface Sum { shift: keyof typeof shifts; date: string; notes: Item[]; incidents: Item[]; doses: Item[]; tasks: Item[] }
const parts = { notes: "Notes to know about", incidents: "Incidents", doses: "Medications: as needed, refused or missed", tasks: "Tasks not done" } as const;
const Summary = ({ s }: { s: Sum }) => Object.entries(parts).every(([k]) => !s[k as keyof typeof parts].length) ? <None>Nothing unusual was recorded.</None> : <>{Object.entries(parts).map(([k, label]) => s[k as keyof typeof parts].length > 0 && <div key={k} className="mb-4"><h3 className="font-semibold text-navy-900">{label}</h3><ul className="list-disc pl-5">{s[k as keyof typeof parts].map((x, i) => <li key={i}>{x.who && <strong className="font-medium text-navy-900">{x.who}: </strong>}{x.text}</li>)}</ul></div>)}</>;
export default async function Handover({ searchParams }: { searchParams: Promise<{ home?: string }> }) {
  const { db, session, write, places } = await load("message.use"), q = await searchParams, home = places.find((p) => p.id === q.home) ?? places[0]; if (!home) return <EmptyState title="No facility yet">Add a facility first.</EmptyState>;
  const [now, past] = await Promise.all([db.rpc("handover_summary", { p_facility: home.id }), db.from("handovers").select("*").eq("facility_id", home.id).order("created_at", { ascending: false }).limit(15)]), s = must(now) as Sum;
  return (<><PageHeader title="Handover" description={`${home.name}, ${shifts[s.shift].toLowerCase()} shift, ${formatDate(s.date)}`}>{write && <Pop open="Sign handover" look="primary" title="Sign and hand over" op="handover.sign" submit="Sign" hidden={{ facility_id: home.id }} fields={[{ name: "note", label: "Anything else the next shift should know?", type: "area" }]} />}</PageHeader>
    {places.length > 1 && <Tabs items={Object.fromEntries(places.map((p) => [p.id, p.name]))} current={home.id} base="/app/handover?home=" />}
    <Section title="This shift so far"><Summary s={s} /></Section>
    <Section title="Signed handovers">{must(past).length ? <List>{must(past).map((h) => <Row key={h.id} title={`${shifts[h.shift as keyof typeof shifts]} shift, ${formatDate(h.on_date)}`} tags={<Status tone={h.received_at ? "success" : "warning"}>{h.received_at ? "Received" : "Not received yet"}</Status>} detail={<><p>{h.author_name}, {formatTime(h.created_at, home.timezone)}{h.received_by_name && `. Received by ${h.received_by_name}, ${formatTime(h.received_at, home.timezone)}`}</p>{h.note && <p className="whitespace-pre-wrap text-navy-900">{h.note}</p>}<details open={!h.received_at}><summary className="cursor-pointer text-blue-600">Details</summary><div className="mt-2"><Summary s={h.summary as Sum} /></div></details></>} actions={!h.received_at && h.author_id !== session.user.id && <Tap op="handover.receive" submit="I received this" variant="primary" hidden={{ id: h.id }} />} />)}</List> : <None>None yet.</None>}</Section></>);
}
