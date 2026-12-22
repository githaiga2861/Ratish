import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import { Banners } from "@/components/banners";
import { Shell } from "@/components/shell";
import { requireWorkspace } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { session, workspace, workspaces, db } = await requireWorkspace();
  const { data } = await db.from("role_permissions").select("permission_key").eq("role_id", workspace.role_id);
  const can = new Set((data ?? []).map((p) => p.permission_key as string));
  const nav = [
    { href: "/app", label: "Dashboard", icon: "dashboard" as const, show: true },
    { href: "/app/residents", label: "Residents", icon: "residents" as const, show: can.has("resident.read") },
    { href: "/app/facilities", label: "Facilities", icon: "facilities" as const, show: can.has("facility.read") },
    { href: "/app/staff", label: "Staff access", icon: "staff" as const, show: can.has("member.read") },
    { href: "/app/audit", label: "Audit log", icon: "audit" as const, show: can.has("audit.read") },
    { href: "/app/billing", label: "Plan and billing", icon: "billing" as const, show: can.has("billing.read") },
    { href: "/app/settings", label: "Settings", icon: "settings" as const, show: can.has("organisation.update") },
  ].filter((n) => n.show);
  return (
    <Shell nav={nav} workspace={workspace} workspaces={workspaces} email={session.user.email ?? ""} idleMinutes={workspace.idle_timeout_minutes}>
      <Banners workspace={workspace} canPay={can.has("billing.read")} />
      {children}
    </Shell>
  );
}
