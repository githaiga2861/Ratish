import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import { Banners } from "@/components/banners";
import { Shell } from "@/components/shell";
import { Alert } from "@/components/ui";
import { permissions, requireWorkspace } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { session, workspace, workspaces, db } = await requireWorkspace();
  const [can, alerts] = await Promise.all([permissions(), db.from("clinical_alerts").select("id").eq("organisation_id", workspace.organisation_id).neq("status", "resolved").limit(100)]);
  const outdated = alerts.error?.code === "PGRST205" || alerts.error?.code === "42P01"; // the app is newer than the database
  const nav = [
    { href: "/app", label: "Dashboard", icon: "dashboard" as const, show: true },
    { href: "/app/residents", label: "Residents", icon: "residents" as const, show: can.has("resident.read") },
    { href: "/app/alerts", label: "Alerts", icon: "alerts" as const, show: can.has("clinical.review"), count: alerts.data?.length },
    { href: "/app/incidents", label: "Incidents", icon: "incidents" as const, show: can.has("incident.create") || can.has("incident.read") },
    { href: "/app/facilities", label: "Facilities", icon: "facilities" as const, show: can.has("facility.read") },
    { href: "/app/staff", label: "Staff access", icon: "staff" as const, show: can.has("member.read") },
    { href: "/app/audit", label: "Audit log", icon: "audit" as const, show: can.has("audit.read") },
    { href: "/app/billing", label: "Plan and billing", icon: "billing" as const, show: can.has("billing.read") },
    { href: "/app/settings", label: "Settings", icon: "settings" as const, show: can.has("organisation.update") },
  ].filter((n) => n.show);
  return (
    <Shell nav={nav} workspace={workspace} workspaces={workspaces} email={session.user.email ?? ""} idleMinutes={workspace.idle_timeout_minutes}>
      {outdated && <div className="mb-6"><Alert tone="critical">A database update is waiting, so some pages won’t open. An administrator needs to run the newest file in <code>supabase/updates</code>.</Alert></div>}
      <Banners workspace={workspace} canPay={can.has("billing.read")} />
      {children}
    </Shell>
  );
}
