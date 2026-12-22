import type { Metadata } from "next";
import { A, List, None, Pop, Row, Section, Tap } from "@/components/app/kit";
import { PageHeader, Status } from "@/components/ui";
import { payerTypes, today, usd } from "@/lib/labels";
import { formatDate } from "@/lib/util";
import { load, must } from "@/server/load";
export const metadata: Metadata = { title: "Invoices" };
interface I { invoice_id: string; resident_name: string; number: string; month: string; payer_type: keyof typeof payerTypes; payer_name: string; status: string; due_on: string | null; total_cents: number; paid_cents: number }
export default async function Invoices() {
  const { db, org, write, places } = await load("billing.manage"), all = must(await db.rpc("receivables", { p_org: org })) as I[], day = today(places[0]?.timezone ?? "America/Los_Angeles");
  const owed = all.filter((i) => i.status === "sent" && i.total_cents > i.paid_cents), late = (i: I) => Math.max(0, Math.round((Date.parse(day) - Date.parse(i.due_on!)) / 864e5)), left = (xs: I[]) => usd(xs.reduce((n, i) => n + i.total_cents - i.paid_cents, 0));
  const ages: [string, I[]][] = [["Not due yet", owed.filter((i) => late(i) === 0)], ["1 to 30 days late", owed.filter((i) => late(i) > 0 && late(i) <= 30)], ["31 to 60 days late", owed.filter((i) => late(i) > 30 && late(i) <= 60)], ["More than 60 days late", owed.filter((i) => late(i) > 60)]];
  const months = Map.groupBy(all, (i) => i.month);
  return (<><PageHeader title="Invoices" description="What residents and payers owe the home.">{write && <Pop open="Create a month’s invoices" look="primary" op="invoices.create" submit="Create drafts" fields={[{ name: "month", label: "Month (year-month)", required: true, value: day.slice(0, 7), hint: "Residents who already have an invoice for the month are skipped." }]} />}</PageHeader>
    <p className="mb-6"><A href="/app/money">Residents’ rates and money</A></p>
    <dl className="mb-8 grid gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-4">{ages.map(([k, xs]) => <div key={k} className="bg-white p-4"><dt className="text-sm text-slate-600">{k}</dt><dd className="font-display text-2xl font-semibold tabular-nums text-navy-900">{left(xs)}</dd></div>)}</dl>
    {all.length === 0 && <None>No invoices yet. Add each resident’s rates first.</None>}
    {[...months].map(([m, xs]) => <Section key={m} title={new Date(`${m}T00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}><List>{xs.map((i) => { const due = i.total_cents - i.paid_cents; return <Row key={i.invoice_id} title={<><A href={`/app/invoices/${i.invoice_id}`}>{i.number}</A>{i.resident_name}</>} tags={<Status tone={i.status === "void" ? "neutral" : i.status === "draft" ? "info" : due === 0 ? "success" : i.due_on! < day ? "critical" : "warning"}>{i.status === "void" ? "Void" : i.status === "draft" ? "Draft" : due === 0 ? "Paid" : i.due_on! < day ? "Late" : "Sent"}</Status>} detail={`${i.payer_name} (${payerTypes[i.payer_type]}). ${usd(i.total_cents)}${i.status === "sent" && due > 0 ? `, ${usd(due)} left, due ${formatDate(i.due_on)}` : ""}`} actions={write && i.status === "draft" && <Tap op="invoice.send" submit="Mark as sent" hidden={{ id: i.invoice_id }} />} />; })}</List></Section>)}</>);
}
