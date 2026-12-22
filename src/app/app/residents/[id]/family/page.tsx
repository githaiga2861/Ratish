import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { A, List, None, Pop, Row, Section } from "@/components/app/kit";
import { Status } from "@/components/ui";
import { familyCategories } from "@/lib/labels";
import { openResident } from "@/lib/resident";
import { formatTime } from "@/lib/util";
import { load, must, staffNames } from "@/server/load";
export const metadata: Metadata = { title: "Family" };
export default async function Family({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params, { db, can, write } = await load(), { facility } = await openResident(id); if (!can.has("family.share")) notFound();
  const [access, updates, people] = await Promise.all([db.from("family_access").select("*").eq("resident_id", id).order("created_at").limit(100), db.from("family_updates").select("id, body, author_name, created_at").eq("resident_id", id).order("created_at", { ascending: false }).limit(50), staffNames()]);
  const who = new Map(people.map((p) => [p.id, p.display_name]));
  return (<>
    <Section title="Updates for family" note="Everyone below with access to updates sees these. Don’t write anything the resident hasn’t agreed to share." action={write && <Pop open="Write an update" look="primary" op="update.add" submit="Share update" hidden={{ resident_id: id }} fields={[{ name: "body", label: "Update", type: "area", required: true }]} />}>{must(updates).length ? <List>{must(updates).map((u) => <Row key={u.id} title={<span className="whitespace-pre-wrap font-normal">{u.body}</span>} detail={`${u.author_name}, ${formatTime(u.created_at, facility.timezone)}`} />)}</List> : <None>No updates yet.</None>}</Section>
    <Section title="Who has access" action={<><A href={`/app/messages?resident=${id}`}>Open family messages</A>{write && <Pop open="Invite family" op="family.invite" submit="Invite" hidden={{ resident_id: id }} fields={[{ name: "email", label: "Email", type: "email", required: true }, { name: "relationship", label: "Relationship", required: true }, { name: "categories", label: "They can see", type: "checks", options: familyCategories, value: ["updates"] }, { name: "consent_by", label: "Who gave permission to share", required: true, hint: "The resident, or the person with legal authority." }]} />}</>}>{must(access).length ? <List>{must(access).map((a) => <Row key={a.id} title={`${who.get(a.membership_id) ?? "Family member"}, ${a.relationship}`} tags={a.ended_at && <Status tone="neutral">Ended</Status>} detail={`${(a.categories as (keyof typeof familyCategories)[]).map((c) => familyCategories[c]).join(", ")}. Permission from ${a.consent_by}`} actions={write && !a.ended_at && <><Pop open="Change" title="What they can see" op="family.change" submit="Save" keep hidden={{ id: a.id }} fields={[{ name: "categories", label: "They can see", type: "checks", options: familyCategories, value: a.categories }]} /><Pop open="End access" look="quiet" op="family.end" submit="End access" variant="danger" hidden={{ id: a.id }}>They stop seeing this resident right away.</Pop></>} />)}</List> : <None>Nobody yet.</None>}</Section></>);
}
