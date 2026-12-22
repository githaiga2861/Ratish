import type { Metadata } from "next";
import { A, List, None, Pop, Row, Section } from "@/components/app/kit";
import { Thread } from "@/components/app/thread";
import { EmptyState, PageHeader, Status } from "@/components/ui";
import { usd } from "@/lib/labels";
import { formatDate, formatTime } from "@/lib/util";
import { load, must } from "@/server/load";
export const metadata: Metadata = { title: "Family" };
interface H { resident_id: string; resident_name: string; facility_id: string; facility_name: string; timezone: string; categories: string[] }
export default async function FamilyHome() {
  const { db, org } = await load(), homes = must(await db.rpc("family_home", { p_org: org })) as H[];
  if (!homes.length) return <EmptyState title="Nothing is shared with you right now">Ask the home if you think this is a mistake.</EmptyState>;
  return <>{await Promise.all(homes.map(async (h) => {
    const has = (c: string) => h.categories.includes(c), [ups, docs, signs, inv, funds] = await Promise.all([db.from("family_updates").select("*").eq("resident_id", h.resident_id).order("created_at", { ascending: false }).limit(50), db.from("documents").select("id, title, family_must_sign").eq("resident_id", h.resident_id).order("title").limit(200), db.from("signatures").select("subject_id, signer_name").eq("resident_id", h.resident_id).eq("signer_role", "family").limit(200), db.from("invoices").select("id, number, month, total_cents, due_on").eq("resident_id", h.resident_id).order("month", { ascending: false }).limit(60), db.from("fund_entries").select("id, on_date, purpose, cents, balance_cents").eq("resident_id", h.resident_id).order("created_at", { ascending: false }).limit(60)]);
    const signed = new Map(must(signs).map((s) => [s.subject_id, s.signer_name]));
    return <div key={h.resident_id} className="mb-14"><PageHeader title={h.resident_name} description={h.facility_name} />
      {has("updates") && <Section title="Updates">{must(ups).length ? <List>{must(ups).map((u) => <Row key={u.id} title={<span className="whitespace-pre-wrap font-normal">{u.body}</span>} detail={`${u.author_name}, ${formatTime(u.created_at, h.timezone)}`} />)}</List> : <None>No updates yet.</None>}</Section>}
      {has("documents") && <Section title="Documents">{must(docs).length ? <List>{must(docs).map((d) => <Row key={d.id} title={<a className="text-blue-600 underline underline-offset-2" href={`/app/documents/${d.id}`}>{d.title}</a>} tags={signed.has(d.id) ? <Status tone="success">Signed by {signed.get(d.id)}</Status> : d.family_must_sign && <Status tone="warning">Please sign</Status>} actions={d.family_must_sign && !signed.has(d.id) && <Pop open="Sign" look="primary" title={`Sign ${d.title}`} op="sign" submit="Sign" hidden={{ subject: "document", id: d.id }} fields={[{ name: "name", label: "Your full name", required: true }, { name: "agree", label: "I have read this document and I am signing it electronically", type: "check" }]}>Open and read the document first. If you prefer paper, ask the home for a copy.</Pop>} />)}</List> : <None>No documents shared.</None>}</Section>}
      {has("invoices") && <><Section title="Invoices">{must(inv).length ? <List>{must(inv).map((i) => <Row key={i.id} title={<A href={`/app/invoices/${i.id}`}>{i.number}</A>} detail={`${usd(Number(i.total_cents))}, due ${formatDate(i.due_on)}`} />)}</List> : <None>No invoices.</None>}</Section>{must(funds).length > 0 && <Section title={`Money held for ${h.resident_name}: ${usd(Number(must(funds)[0]!.balance_cents))}`}><List>{must(funds).map((x) => <Row key={x.id} title={`${usd(Number(x.cents))}: ${x.purpose}`} detail={`${formatDate(x.on_date)}. Balance ${usd(Number(x.balance_cents))}`} />)}</List></Section>}</>}
      {has("messages") && <Section title="Messages" note="For something urgent, call the home."><Thread facility={h.facility_id} resident={h.resident_id} timezone={h.timezone} /></Section>}</div>;
  }))}</>;
}
