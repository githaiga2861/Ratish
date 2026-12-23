import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, EmptyState, PageHeader, Status, Table, type Tone } from "@/components/ui";
import { plans, type PlanKey } from "@/content/plans";
import { paddleEnv } from "@/lib/env";
import { requireWorkspace } from "@/lib/session";
import { formatTime } from "@/lib/util";
import { AwaitPayment, Checkout, PortalButton } from "./checkout";
export const metadata: Metadata = { title: "Plan and billing" };
type Sub = { plan: PlanKey; status: keyof typeof labels; trial_ends_at: string | null; current_period_end: string | null; cancels_at: string | null; max_facilities: number; max_residents_per_facility: number; paddle_subscription_id: string | null };
const labels = { trialing: ["info", "Free trial"], active: ["success", "Active"], past_due: ["warning", "Payment overdue"], paused: ["neutral", "Paused"], canceled: ["neutral", "Canceled"] } satisfies Record<string, [Tone, string]>;

export default async function Billing({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  const { paid } = await searchParams;
  const { db, workspace } = await requireWorkspace();
  const org = workspace.organisation_id;
  const [sub, payments, places, home] = await Promise.all([
    db.from("subscriptions").select("plan, status, trial_ends_at, current_period_end, cancels_at, max_facilities, max_residents_per_facility, paddle_subscription_id").eq("organisation_id", org).maybeSingle<Sub>(),
    db.from("subscription_payments").select("id, status, amount_minor, currency, invoice_number, occurred_at").eq("organisation_id", org).order("occurred_at", { ascending: false }).limit(24),
    db.from("facilities").select("id").eq("organisation_id", org).is("archived_at", null),
    db.from("organisations").select("timezone").eq("id", org).single<{ timezone: string }>(),
  ]);
  if (sub.error || payments.error || places.error || home.error) throw new Error("Billing query failed");
  if (!sub.data) notFound(); // the database shows this row only to people who may see billing
  const s = sub.data, tz = home.data.timezone, ready = paddleEnv() !== null;
  const subscribed = s.paddle_subscription_id !== null && s.status !== "canceled";
  const fresh = s.status === "trialing" && s.paddle_subscription_id === null;
  const [tone, label] = labels[s.status];
  const money = (minor: number, currency: string) => {
    const f = new Intl.NumberFormat("en-US", { style: "currency", currency });
    return f.format(minor / 10 ** (f.resolvedOptions().maximumFractionDigits ?? 2));
  };
  const facts = [
    ["Plan", <span key="p" className="flex flex-wrap items-center gap-2">{plans[s.plan].name}<Status tone={tone}>{label}</Status></span>],
    ["Covers", s.max_residents_per_facility > 1000 ? `${s.max_facilities} facilities` : `${s.max_facilities} ${s.max_facilities === 1 ? "facility" : "facilities"}, up to ${s.max_residents_per_facility} residents in each`],
    ...(s.status === "trialing" && s.trial_ends_at ? [[subscribed ? "Trial ends and billing starts" : "Trial ends", formatTime(s.trial_ends_at, tz)]] : []),
    ...(s.cancels_at ? [["Ends on", formatTime(s.cancels_at, tz)]] : subscribed && s.status !== "trialing" && s.current_period_end ? [["Renews", formatTime(s.current_period_end, tz)]] : []),
  ] as [string, React.ReactNode][];
  return (<><PageHeader title="Plan and billing" />
    {paid && (subscribed ? <div className="mb-6"><Alert tone="success">{s.status === "trialing" ? "Thank you. Your 30-day free trial has started." : "Thank you. Your plan is active."} <Link className="font-semibold underline underline-offset-2" href="/app/onboarding">Continue setting up</Link></Alert></div> : <AwaitPayment />)}
    <dl className="mb-8 divide-y divide-slate-200 border-y border-slate-200">{facts.map(([k, v]) => <div key={k} className="grid gap-1 py-3 sm:grid-cols-[12rem_1fr]"><dt>{k}</dt><dd className="font-medium text-navy-900">{v}</dd></div>)}</dl>
    {!ready ? <Alert>Online payment isn’t switched on yet. <Link className="font-semibold underline underline-offset-2" href="/contact?topic=sales">Contact us</Link> to arrange a plan.</Alert>
      : subscribed ? <div><p className="mb-3">Change your plan or card, download invoices, or cancel on Paddle’s secure billing page.</p><PortalButton /></div>
      : <section><h2 className="mb-2 text-lg">{fresh ? "Start your 30-day free trial" : "Choose a plan"}</h2>{fresh && <p className="mb-4 max-w-xl">Choose a plan and add a payment method. You won’t be charged until your trial ends, and we’ll email you at least 7 days before.</p>}<Checkout facilities={Math.max(places.data.length, 1)} trial={fresh} /></section>}
    <section className="mt-10"><h2 className="mb-3 text-lg">Payments</h2>{payments.data.length === 0 ? <EmptyState title="No payments yet">Receipts appear here after your first payment.</EmptyState> : <Table label="Payments" head={["Date", "Amount", "Invoice", "Status"]}>{payments.data.map((p) => <tr key={p.id}><td>{formatTime(p.occurred_at, tz)}</td><td>{money(p.amount_minor, p.currency)}</td><td>{p.invoice_number ?? "None"}</td><td><Status tone={p.status === "completed" ? "success" : "critical"}>{p.status === "completed" ? "Paid" : "Failed"}</Status></td></tr>)}</Table>}</section>
  </>);
}
