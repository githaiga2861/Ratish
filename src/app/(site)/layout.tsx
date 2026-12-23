import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { SiteHeader } from "@/components/site/header";
import { IconPaint } from "@/components/site/icon3d";
import { Motion } from "@/components/site/motion";
import { PayMethods, wrap } from "@/components/site/parts";
import { industries } from "@/content/industries";
import { legal } from "@/content/legal";
import { groups, modules } from "@/content/modules";

export const metadata: Metadata = {
  title: { default: "CareSync: care home software for the whole team", template: "%s | CareSync" },
  description: "Clinical records, medication, staffing, billing and compliance for care homes and agencies, in one shared system.",
  robots: { index: process.env.SITE_LIVE === "true" }, // hidden from search until launch
  openGraph: { siteName: "CareSync", type: "website", images: [{ url: "/brand/caresync-og.png", width: 1200, height: 630, alt: "CareSync. Every Team. Every Task. In Sync." }] },
  twitter: { card: "summary_large_image" },
};
const columns = [
  { title: "Product", links: [["/product", "Platform"], ["/integrations", "Integrations"], ["/pricing", "Pricing"], ["/security", "Security"], ["/status", "System status"]] },
  { title: "Industries", links: industries.map((i) => [`/industries/${i.slug}`, i.name]) },
  { title: "Company", links: [["/about", "About"], ["/resources", "Resources"], ["/contact", "Contact"], ["/demo", "Request a demo"], ["/login", "Log in"]] },
  { title: "Legal", links: legal.map((l) => [`/legal/${l.slug}`, l.name]) },
];

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-base">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Skip to content</a>
      <IconPaint />
      <SiteHeader product={groups.map((title) => ({ title, items: modules.filter((m) => m.group === title).map((m) => ({ href: `/product/${m.slug}`, name: m.name })) }))} industries={industries.map((i) => ({ href: `/industries/${i.slug}`, name: i.name }))} />
      <main id="main">{children}</main>
      <footer className="border-t border-slate-200 bg-slate-50 text-center">
        <div className={`${wrap} py-14`}>
          <div className="mb-10 flex flex-col items-center"><Logo size={36} /><p className="mt-3 font-display text-lg font-bold text-navy-900">Every Team. Every Task. In Sync.</p></div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{columns.map((c) => <nav key={c.title} aria-label={c.title} className="rounded-2xl border border-slate-200 bg-white p-6"><h2 className="mb-2 !text-lg font-bold">{c.title}</h2><ul>{c.links.map(([href, name]) => <li key={href}><Link className="inline-block py-1 text-[0.9375rem] hover:text-blue-600 hover:underline" href={href!}>{name}</Link></li>)}</ul></nav>)}</div>
          <div className="mt-10"><h2 className="mb-4 !text-base font-bold">Payment methods we accept</h2><PayMethods compact /></div>
        </div>
        <p className={`${wrap} border-t border-slate-200 py-6 text-sm text-slate-600`}>CareSync is not endorsed by any government agency. Photos show models, not CareSync customers, residents or staff. Photos from Pexels. © 2026 CareSync</p>
      </footer>
      <Motion />
    </div>
  );
}
