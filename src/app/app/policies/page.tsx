import type { Metadata } from "next";
import { List, None, Pop, Row, Tap } from "@/components/app/kit";
import { PageHeader, Status } from "@/components/ui";
import { load, must, myMembership, workers } from "@/server/load";
export const metadata: Metadata = { title: "Policies" };
export default async function Policies() {
  const { db, org, admin, can, write } = await load("message.use"), me = await myMembership();
  const [policies, acks] = await Promise.all([db.from("policies").select("*").eq("organisation_id", org).is("retired_at", null).order("title").limit(200), db.from("policy_acks").select("policy_id, membership_id").eq("organisation_id", org).limit(1000)]);
  const staff = can.has("staff.manage") ? await workers() : [], by = Map.groupBy(must(acks), (a) => a.policy_id as string);
  return (<><PageHeader title="Policies" description="Read each one, then sign that you understand it.">{admin && write && <Pop open="Add a policy" look="primary" op="policy.add" submit="Publish to staff" fields={[{ name: "title", label: "Title", required: true }, { name: "body", label: "Policy", type: "area", required: true }]} note="To change a policy later, add the new version and retire the old one, so everyone signs again." />}</PageHeader>
    {must(policies).length ? <List>{must(policies).map((p) => { const signed = by.get(p.id) ?? [], mine = signed.some((a) => a.membership_id === me.id); return <Row key={p.id} title={p.title} tags={<Status tone={mine ? "success" : "warning"}>{mine ? "You signed this" : "Not signed"}</Status>} detail={<><details><summary className="cursor-pointer text-blue-600">Read</summary><p className="mt-2 whitespace-pre-wrap text-navy-900">{p.body}</p></details>{staff.length > 0 && <p>{signed.length} signed. {staff.length <= 60 && <>Waiting for {staff.filter((s) => !signed.some((a) => a.membership_id === s.id)).map((s) => s.display_name).join(", ") || "nobody"}</>}</p>}</>} actions={write && <>{!mine && <Tap op="policy.ack" submit="I read and understand it" variant="primary" hidden={{ policy_id: p.id }} />}{admin && <Pop open="Retire" look="quiet" title={`Retire ${p.title}?`} op="policy.retire" submit="Retire" variant="danger" hidden={{ id: p.id }}>Staff no longer see it. Signatures are kept.</Pop>}</>} />; })}</List> : <None>No policies yet.</None>}</>);
}
