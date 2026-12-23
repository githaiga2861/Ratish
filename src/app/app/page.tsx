import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button, EmptyState, PageHeader, Status } from "@/components/ui";
import { permissions, requirePaymentMethod, requireWorkspace } from "@/lib/session";
import { formatTime } from "@/lib/util";
import { dismissChecklist } from "./actions";
import { describe } from "./audit/describe";
import { finished, nextStep, steps, type OnboardingState } from "./onboarding/steps";

export const metadata: Metadata = { title: "Dashboard" };
type Summary = { facilities: number; beds: number; residents: number; staff: number };

export default async function Dashboard() {
  const { db, workspace } = await requireWorkspace();
  const org = workspace.organisation_id;
  if (workspace.role_key === "family_member") redirect("/app/family");
  await requirePaymentMethod();
  const admin = workspace.role_key === "org_admin";
  const can = await permissions();
  const [summary, recent, home, setup, alerts, notes, today, gaps] = await Promise.all([
    db.rpc("workspace_summary", { p_org: org }).single<Summary>(),
    db.from("audit_log").select("id, occurred_at, action, table_name, actor_id").eq("organisation_id", org).order("id", { ascending: false }).limit(6),
    db.from("organisations").select("timezone").eq("id", org).single<{ timezone: string }>(),
    admin ? db.rpc("onboarding_state", { p_org: org }).single<OnboardingState>() : null,
    can.has("clinical.review") ? db.from("clinical_alerts").select("id, severity, summary").eq("organisation_id", org).neq("status", "resolved").order("created_at", { ascending: false }).limit(100) : null,
    can.has("note.create") ? db.rpc("notes_expected", { p_org: org }) : null,
    can.has("task.complete") ? db.rpc("today_counts", { p_org: org }) : null,
    can.has("compliance.read") ? db.rpc("compliance_gaps", { p_org: org }) : null,
  ]);
  const waiting = (notes?.data ?? []) as { resident_id: string; resident_name: string; facility_name: string; shift: string }[];
  const urgent = [...(alerts?.data ?? [])].sort((a, b) => Number(b.severity === "critical") - Number(a.severity === "critical"));
  const todo = setup?.data && !setup.data.dismissed && !workspace.is_demo && nextStep(setup.data) ? setup.data : null;
  if (summary.error || home.error) throw new Error("Dashboard query failed");
  const s = summary.data;
  const own = workspace.role_key === "caregiver";
  const seesResidents = workspace.role_key !== "billing_admin" && workspace.role_key !== "family_member";
  const cards = [
    ...(seesResidents ? [{ label: own ? "My residents" : "Residents", value: s.residents, note: own ? "Assigned to you" : s.beds > 0 ? `${Math.round((s.residents / s.beds) * 100)}% of ${s.beds} licensed beds` : "No beds set up yet" }] : []),
    { label: "Facilities", value: s.facilities, note: "You can access" },
    ...(["org_admin", "facility_manager"].includes(workspace.role_key) ? [{ label: "Active staff", value: s.staff, note: "With CareSync access" }] : []),
  ];
  if (alerts?.data) cards.push({ label: "Open alerts", value: urgent.length, note: urgent.length ? `${urgent.filter((a) => a.severity === "critical").length} critical` : "Nothing waiting" });
  const day = ((today?.data ?? []) as { due: number; late: number; tasks_left: number }[]).reduce((n, x) => ({ due: n.due + x.due, late: n.late + x.late, tasks_left: n.tasks_left + x.tasks_left }), { due: 0, late: 0, tasks_left: 0 }), missing = ((gaps?.data ?? []) as { overdue: boolean }[]).filter((g) => g.overdue).length;
  const now = [can.has("med.administer") && today?.data && { href: "/app/meds", label: "Doses due", value: day.due + day.late, note: day.late ? `${day.late} late` : "None late", bad: day.late > 0 }, today?.data && { href: "/app/tasks", label: "Tasks left this shift", value: day.tasks_left, note: day.tasks_left ? "Open the list" : "All done", bad: false }, gaps?.data && { href: "/app/compliance", label: "Compliance items overdue", value: missing, note: missing ? "Open the list" : "Nothing overdue", bad: missing > 0 }].filter((x) => !!x);
  return (
    <>
      <PageHeader title="Dashboard" description={workspace.organisation_name}>{workspace.is_demo && <Status tone="info">Demo data</Status>}</PageHeader>
      {todo && (
        <section aria-labelledby="setup" className="mb-8 rounded-lg border border-slate-300 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 id="setup" className="text-lg">Getting started</h2><form action={dismissChecklist}><Button type="submit" variant="quiet">Hide this list</Button></form></div>
          <ul className="divide-y divide-slate-200">{steps.map((x) => <li key={x.key} className="flex min-h-12 items-center justify-between gap-4"><Link className="font-medium text-navy-900 underline-offset-4 hover:underline" href={`/app/onboarding?step=${x.key}`}>{x.label}</Link>{todo[x.key] ? <Status tone="success">Done</Status> : finished(todo, x.key) ? <Status tone="neutral">Skipped</Status> : <Status tone="info">To do</Status>}</li>)}</ul>
        </section>
      )}
      {now.length > 0 && <ul className="mb-6 grid gap-3 sm:grid-cols-3">{now.map((x) => <li key={x.href}><Link href={x.href} className="flex min-h-24 flex-col justify-between rounded-lg border border-slate-300 p-4 hover:border-blue-500"><span className="text-navy-900">{x.label}</span><span className="flex items-baseline gap-3"><span className="font-display text-3xl font-semibold tabular-nums text-navy-900">{x.value}</span><span className={x.bad ? "font-medium text-critical" : "text-slate-600"}>{x.note}</span></span></Link></li>)}</ul>}
      <dl className="grid gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))]">
        {cards.map((c) => (
          <div key={c.label} className="bg-white p-5">
            <dt className="text-sm text-slate-600">{c.label}</dt>
            <dd className="mt-1 font-display text-3xl font-semibold tabular-nums text-navy-900">{c.value}</dd>
            <dd className="mt-1 text-sm text-slate-500">{c.note}</dd>
          </div>
        ))}
      </dl>
      {s.facilities === 0 && !todo && <div className="mt-6"><EmptyState title="Add your first facility">{workspace.role_key === "org_admin" ? <Link className="font-semibold text-blue-600 underline" href="/app/facilities">Go to Facilities</Link> : "Ask your administrator to give you access to one."}</EmptyState></div>}
      {(urgent.length > 0 || waiting.length > 0) && (
        <div className="mt-8 grid gap-8 lg:grid-cols-2">
          {urgent.length > 0 && <section><h2 className="mb-3 text-lg">Needs review</h2><ul className="divide-y divide-slate-200 border-y border-slate-200">{urgent.slice(0, 5).map((a) => <li key={a.id} className="flex items-start justify-between gap-3 py-2.5"><span className="text-navy-900">{a.summary}</span><Status tone={a.severity === "critical" ? "critical" : "warning"}>{a.severity === "critical" ? "Critical" : "Review"}</Status></li>)}</ul><Link className="mt-3 inline-block font-medium text-blue-600 underline underline-offset-4" href="/app/alerts">Open alerts</Link></section>}
          {waiting.length > 0 && <section><h2 className="mb-3 text-lg">No progress note yet</h2><ul className="divide-y divide-slate-200 border-y border-slate-200">{waiting.slice(0, 8).map((n) => <li key={n.resident_id} className="flex justify-between gap-3 py-2.5"><Link className="text-blue-600 underline underline-offset-2" href={`/app/residents/${n.resident_id}`}>{n.resident_name}</Link><span className="text-slate-600">{n.facility_name}</span></li>)}</ul>{waiting.length > 8 && <p className="mt-2 text-slate-600">And {waiting.length - 8} more.</p>}</section>}
        </div>
      )}
      {!!recent.data?.length && (
        <section className="mt-8">
          <div className="mb-3 flex items-baseline justify-between"><h2 className="text-lg">Recent activity</h2><Link className="text-sm font-medium text-blue-600 underline underline-offset-2" href="/app/audit">Open audit log</Link></div>
          <ul className="divide-y divide-slate-200 border-y border-slate-200">
            {recent.data.map((r) => <li key={r.id} className="flex flex-wrap justify-between gap-x-4 py-2.5"><span className="text-navy-900">{describe(r.action, r.table_name)}</span><time className="text-sm text-slate-500" dateTime={r.occurred_at}>{formatTime(r.occurred_at, home.data.timezone)}</time></li>)}
          </ul>
        </section>
      )}
    </>
  );
}
