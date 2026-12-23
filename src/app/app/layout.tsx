import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import { Banners } from "@/components/banners";
import { OfflineNotes } from "@/components/app/offline-notes";
import { Shell } from "@/components/shell";
import { Alert } from "@/components/ui";
import { Toast } from "@/components/ui/toast";
import { permissions, requireWorkspace } from "@/lib/session";

const SCHEMA = "20261225001000"; // change this with every migration

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { session, workspace, workspaces, db } = await requireWorkspace();
  const family = workspace.role_key === "family_member";
  const [can, version, alerts] = await Promise.all([permissions(), db.rpc("schema_version"), db.from("clinical_alerts").select("id").eq("organisation_id", workspace.organisation_id).neq("status", "resolved").limit(100)]);
  const outdated = version.data !== SCHEMA; // the app is newer than the database
  const nav = [
    { group: "Today", href: "/app", label: "Dashboard", icon: "dashboard" as const, show: !family },
    { group: "Today", href: "/app/family", label: "My family", icon: "residents" as const, show: family },
    { group: "Today", href: "/app/meds", label: "Med pass", icon: "meds" as const, show: can.has("med.administer") },
    { group: "Today", href: "/app/tasks", label: "Tasks", icon: "tasks" as const, show: can.has("task.complete") },
    { group: "Today", href: "/app/alerts", label: "Alerts", icon: "alerts" as const, show: can.has("clinical.review"), count: alerts.data?.length },
    { group: "Today", href: "/app/handover", label: "Handover", icon: "handover" as const, show: can.has("message.use") },
    { group: "Today", href: "/app/messages", label: "Messages", icon: "messages" as const, show: can.has("message.use") },
    { group: "Residents", href: "/app/residents", label: "Residents", icon: "residents" as const, show: can.has("resident.read") },
    { group: "Residents", href: "/app/incidents", label: "Incidents", icon: "incidents" as const, show: can.has("incident.create") || can.has("incident.read") },
    { group: "Residents", href: "/app/delegation", label: "Nurse delegation", icon: "delegation" as const, show: can.has("delegation.read") },
    { group: "Residents", href: "/app/forms", label: "Forms", icon: "forms" as const, show: can.has("message.use") },
    { group: "Residents", href: "/app/inquiries", label: "Inquiries", icon: "inquiries" as const, show: can.has("inquiry.manage") },
    { group: "Team", href: "/app/schedule", label: "Schedule", icon: "schedule" as const, show: can.has("schedule.read") },
    { group: "Team", href: "/app/time", label: "Hours", icon: "time" as const, show: can.has("schedule.read") },
    { group: "Team", href: "/app/visits", label: "Home visits", icon: "visits" as const, show: can.has("schedule.read") },
    { group: "Team", href: "/app/policies", label: "Policies", icon: "policies" as const, show: can.has("message.use") },
    { group: "Team", href: "/app/staff", label: "Staff access", icon: "staff" as const, show: can.has("member.read") },
    { group: "Business", href: "/app/compliance", label: "Compliance", icon: "compliance" as const, show: can.has("compliance.read") },
    { group: "Business", href: "/app/invoices", label: "Invoices", icon: "invoices" as const, show: can.has("billing.manage") },
    { group: "Business", href: "/app/money", label: "Resident money", icon: "billing" as const, show: can.has("billing.manage") },
    { group: "Business", href: "/app/reports", label: "Reports", icon: "reports" as const, show: can.has("report.read") },
    { group: "Workspace", href: "/app/facilities", label: "Facilities", icon: "facilities" as const, show: can.has("facility.read") && !family },
    { group: "Workspace", href: "/app/audit", label: "Audit log", icon: "audit" as const, show: can.has("audit.read") },
    { group: "Workspace", href: "/app/billing", label: "Plan and billing", icon: "billing" as const, show: can.has("billing.read") },
    { group: "Workspace", href: "/app/settings", label: "Settings", icon: "settings" as const, show: can.has("organisation.update") },
  ].filter((n) => n.show);
  return (
    <Shell nav={nav} workspace={workspace} workspaces={workspaces} email={session.user.email ?? ""} idleMinutes={workspace.idle_timeout_minutes}>
      {outdated && <div className="mb-6"><Alert tone="critical">A database update is waiting, so some pages won’t open. An administrator needs to run the newest file in <code>supabase/updates</code>.</Alert></div>}
      <OfflineNotes user={session.user.id} />
      <Banners workspace={workspace} canPay={can.has("billing.read")} />
      {children}
      <Toast />
    </Shell>
  );
}
