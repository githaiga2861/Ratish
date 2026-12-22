import type { Metadata } from "next";
import Link from "next/link";
import { FinalCta, InDevelopment, PageIntro, wrap } from "@/components/site/parts";
import { groups, modules } from "@/content/modules";
export const metadata: Metadata = { title: "Platform", description: "Sixteen connected parts covering care, team, business and oversight." };
export default function Product() {
  return (<>
    <PageIntro title="Everything your organization runs on, connected">Start with the parts you need. They share the same residents, staff and dates, so nothing has to be typed twice.<InDevelopment /></PageIntro>
    <div className={`${wrap} pb-20`}>{groups.map((g) => <section key={g} className="grid gap-6 border-t border-slate-300 py-10 lg:grid-cols-[1fr_3fr]"><h2 className="text-2xl">{g}</h2><ul className="grid gap-x-10 gap-y-6 sm:grid-cols-2">{modules.filter((m) => m.group === g).map((m) => <li key={m.slug}><Link className="font-display text-lg font-semibold text-navy-900 underline-offset-4 hover:text-blue-600 hover:underline" href={`/product/${m.slug}`}>{m.name}</Link><p>{m.summary}</p></li>)}</ul></section>)}</div>
    <FinalCta />
  </>);
}
