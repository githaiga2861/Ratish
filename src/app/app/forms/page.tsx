import type { Metadata } from "next";
import { A, List, None, Pop, Row, Section } from "@/components/app/kit";
import { PageHeader } from "@/components/ui";
import type { F } from "@/components/ui/auto-form";
import { LinkButton } from "@/components/ui/link-button";
import { options } from "@/lib/labels";
import { formatTime } from "@/lib/util";
import { load, must, myMembership, residentNames } from "@/server/load";
export const metadata: Metadata = { title: "Forms" };
export interface Question { label: string; type: "text" | "area" | "number" | "date" | "check" | "select"; required: boolean; choices: string }
export default async function Forms() {
  const { db, org, admin, write, places, zone } = await load("message.use"), me = await myMembership();
  const [forms, entries, people] = await Promise.all([db.from("form_templates").select("*").eq("organisation_id", org).order("title").limit(200), db.from("form_entries").select("id, template_id, resident_id, facility_id, author_name, created_at").eq("organisation_id", org).order("created_at", { ascending: false }).limit(50), residentNames()]);
  const all = must(forms), name = new Map(all.map((f) => [f.id, f.title])), who = new Map(people.map((p) => [p.id, p.name])), place = new Map(places.map((p) => [p.id, p.name])), here = Object.fromEntries(people.filter((p) => p.here).map((p) => [p.id, p.name]));
  const ask = (q: Question, i: number): F => ({ name: `a_${i}`, label: q.label, required: q.required, ...(q.type === "select" ? { type: "select", options: Object.fromEntries(q.choices.split(",").map((c) => c.trim()).filter(Boolean).map((c) => [c, c])) } : { type: q.type }) });
  return (<><PageHeader title="Forms" description="Your own checklists and records, filled in on a phone and kept for good.">{admin && write && <LinkButton href="/app/forms/new">Build a form</LinkButton>}</PageHeader>
    {all.some((f) => !f.retired_at) ? <List>{all.filter((f) => !f.retired_at).map((f) => <Row key={f.id} title={f.title} detail={`${f.about === "resident" ? "About a resident" : "About the home"}, ${f.fields.length} questions`} actions={write && places.length > 0 && <><Pop open="Fill in" look="primary" title={f.title} op="form.fill" submit="Sign and save" hidden={{ template_id: f.id, ...(f.about === "resident" && { facility_id: places[0]!.id }) }} fields={[...(f.about === "resident" ? [{ name: "resident_id", label: "Resident", required: true, options: here }] : [{ name: "facility_id", label: "Facility", required: true, options: options(places) }]), ...(f.fields as Question[]).map(ask), { name: "signer_name", label: "Your name, as your signature", required: true, value: me.display_name }]} />{admin && <Pop open="Retire" look="quiet" title={`Retire ${f.title}?`} op="form.retire" submit="Retire" variant="danger" hidden={{ id: f.id }}>Nobody can fill it in any more. Completed ones are kept.</Pop>}</>} />)}</List> : <None>No forms yet.{admin && " Try a refrigerator temperature log or a room check."}</None>}
    {must(entries).length > 0 && <Section title="Recently completed"><List>{must(entries).map((e) => <Row key={e.id} title={<A href={`/app/forms/${e.id}`}>{name.get(e.template_id) ?? "Form"}</A>} detail={`${(e.resident_id && who.get(e.resident_id)) || place.get(e.facility_id)}. ${e.author_name}, ${formatTime(e.created_at, zone.get(e.facility_id) ?? "America/Los_Angeles")}`} />)}</List></Section>}</>);
}
