"use client";
import clsx from "clsx";
import { ArrowRightLeft, BadgeCheck, BarChart3, Bell, BookOpen, Building2, CalendarDays, ClipboardList, Clock, CreditCard, FileText, LayoutDashboard, ListChecks, LogOut, MapPin, Menu, MessageSquare, PhoneIncoming, Pill, Receipt, Settings, ShieldCheck, Stethoscope, TriangleAlert, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { signOut } from "@/app/(auth)/actions";
import { hardNavigate } from "@/lib/navigate";
import { switchWorkspace } from "@/app/app/actions";
import type { Workspace } from "@/lib/session";
import { IdleGuard } from "./idle-guard";
import { Logo } from "./logo";

const icons = { dashboard: LayoutDashboard, residents: Users, facilities: Building2, staff: ShieldCheck, audit: ClipboardList, billing: CreditCard, alerts: Bell, incidents: TriangleAlert, settings: Settings, meds: Pill, tasks: ListChecks, handover: ArrowRightLeft, messages: MessageSquare, delegation: Stethoscope, forms: FileText, inquiries: PhoneIncoming, schedule: CalendarDays, time: Clock, visits: MapPin, policies: BookOpen, compliance: BadgeCheck, invoices: Receipt, reports: BarChart3 };

export function Shell({ nav, workspace, workspaces, email, idleMinutes, children }: {
  nav: { group: string; href: string; label: string; icon: keyof typeof icons; count?: number }[];
  workspace: Workspace; workspaces: Workspace[]; email: string; idleMinutes: number; children: React.ReactNode;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Skip to content</a>
      <IdleGuard minutes={idleMinutes} />
      <div className="bg-navy-900 text-slate-200 print:hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4">
          <Logo reversed size={28} />
          <button type="button" className="-mr-2 grid size-11 place-items-center rounded lg:hidden" aria-expanded={open} aria-controls="nav" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
        </div>
        <div id="nav" className={clsx("flex-1 flex-col gap-6 px-3 pb-4 lg:flex", open ? "flex" : "hidden")}>
          <div className="px-2">
            {workspaces.length > 1 ? (
              <>
                <label htmlFor="workspace" className="mb-1 block text-xs text-slate-300">Workspace</label>
                <select id="workspace" defaultValue={workspace.organisation_id} onChange={(e) => switchWorkspace(e.target.value).then(() => hardNavigate("/app"))} className="min-h-10 w-full rounded-md border border-slate-500 bg-navy-700 px-2 text-sm text-white">
                  {workspaces.map((w) => <option key={w.organisation_id} value={w.organisation_id}>{w.organisation_name}</option>)}
                </select>
              </>
            ) : <p className="text-sm font-semibold text-white">{workspace.organisation_name}</p>}
            <p className="mt-1 text-xs text-slate-300">{workspace.role_name}</p>
          </div>
          <nav aria-label="Main" className="flex flex-col gap-4">
            {[...Map.groupBy(nav, (n) => n.group)].map(([group, items]) => <div key={group} className="flex flex-col gap-0.5"><p className="px-3 pb-1 text-xs text-slate-300">{group}</p>{items.map(({ href, label, icon, count }) => {
              const Icon = icons[icon];
              const current = href === "/app" ? path === href : path === href || path.startsWith(`${href}/`);
              return <Link key={href} href={href} onClick={() => setOpen(false)} aria-current={current ? "page" : undefined} className={clsx("flex min-h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors", current ? "bg-navy-700 text-white" : "hover:bg-navy-800 hover:text-white")}><Icon size={18} aria-hidden />{label}{!!count && <span className="ml-auto rounded bg-white px-1.5 text-xs font-semibold leading-5 text-critical">{count > 99 ? "99+" : count}<span className="sr-only"> open</span></span>}</Link>;
            })}</div>)}
          </nav>
          <div className="mt-auto border-t border-navy-700 px-2 pt-4">
            <p className="truncate text-xs text-slate-300" title={email}>{email}</p>
            <form action={signOut}><button className="mt-1 flex min-h-10 items-center gap-2 text-sm font-medium hover:text-white"><LogOut size={16} aria-hidden />Sign out</button></form>
          </div>
        </div>
      </div>
      <main id="main" className="mx-auto w-full max-w-6xl px-5 py-8 lg:px-10">{children}</main>
    </div>
  );
}
