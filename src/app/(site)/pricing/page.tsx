import { Check, Minus } from "lucide-react";
import type { Metadata } from "next";
import { Calculator } from "@/components/site/calculator";
import { Faq, FinalCta, PageIntro, wrap } from "@/components/site/parts";
import { LinkButton } from "@/components/ui/link-button";
import { comparison, plans, pricingFaq, type PlanKey } from "@/content/plans";
export const metadata: Metadata = { title: "Pricing", description: "CareSync prices per facility, with a 30-day free trial and no card." };
const keys = Object.keys(plans) as PlanKey[];
export default function Pricing() {
  return (<>
    <PageIntro title="A price per home, not per login">Invite your whole team. You’ll see the final price before you pay anything.</PageIntro>
    <div className={wrap}><div className="grid border-y border-slate-300 md:grid-cols-3 md:divide-x md:divide-slate-300">
      {keys.map((k) => { const p = plans[k]; return (
        <section key={k} className={`flex flex-col border-b border-slate-300 p-6 last:border-b-0 md:border-b-0 lg:p-8 ${k === "professional" ? "bg-blue-50" : ""}`}>
          <h2 className="text-xl">{p.name}</h2><p className="mt-1 min-h-12">{p.summary}</p>
          <p className="mt-5 font-display text-4xl font-semibold tabular-nums text-navy-900">{p.monthly ? `$${p.monthly}` : "Custom"}</p>
          <p className="mb-6 text-slate-600">{p.monthly ? `a month per facility, up to ${p.maxResidents} residents` : "Priced around your organization"}</p>
          <LinkButton className="mt-auto" variant={k === "professional" ? "primary" : "secondary"} href={p.monthly ? "/start-trial" : "/contact?topic=sales"}>{p.monthly ? "Start free trial" : "Contact sales"}</LinkButton>
        </section>); })}
    </div></div>
    <section className={`${wrap} py-16`}><h2 className="mb-6 text-3xl">Work out your price</h2><Calculator /></section>
    <section className={`${wrap} pb-16`}><h2 className="mb-6 text-3xl">Compare plans</h2><div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Plan comparison"><table className="w-full min-w-[36rem] text-left"><thead><tr className="border-b border-navy-900 text-navy-900"><th scope="col" className="py-3 font-semibold">Feature</th>{keys.map((k) => <th key={k} scope="col" className="px-4 py-3 text-center font-semibold">{plans[k].name}</th>)}</tr></thead><tbody className="divide-y divide-slate-200">{comparison.map(([f, ...has]) => <tr key={f}><th scope="row" className="py-3 pr-4 font-normal">{f}</th>{has.map((h, i) => <td key={i} className="px-4 text-center">{h ? <Check size={20} className="mx-auto text-success" aria-label="Included" /> : <Minus size={20} className="mx-auto text-slate-400" aria-label="Not included" />}</td>)}</tr>)}</tbody></table></div><p className="mt-4 text-[0.9375rem] text-slate-600">Features become available as each part of CareSync is released. Fax is an optional add-on.</p></section>
    <div className="border-t border-slate-200"><Faq items={pricingFaq} /></div><FinalCta />
  </>);
}
