import { Building2, House, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import { Calculator } from "@/components/site/calculator";
import { Icon3D } from "@/components/site/icon3d";
import { CheckCard, Faq, FinalCta, PageIntro, PaymentSection, Section, TrialNote, wrap } from "@/components/site/parts";
import { Status } from "@/components/ui";
import { LinkButton } from "@/components/ui/link-button";
import { comparison, plans, pricingFaq, type PlanKey } from "@/content/plans";
export const metadata: Metadata = { title: "Pricing", description: "Simple prices per facility, with a 30-day free trial. See plans, what each includes and the payment methods we accept." };
const keys = Object.keys(plans) as PlanKey[];
const look = { essentials: [House, "blue"], professional: [Sparkles, "teal"], enterprise: [Building2, "navy"] } as const;
const sets = [["Included in every plan", 1], ["Added with Professional", 2], ["Added with Enterprise", 3]] as const;
const first = (r: (typeof comparison)[number]) => (r[1] ? 1 : r[2] ? 2 : 3);
export default function Pricing() {
  return (<>
    <PageIntro title="One clear price per home">Invite your whole team at no extra cost. No setup fee.</PageIntro>
    <div className={`${wrap} pb-20`}><ul className="grid items-stretch gap-6 md:grid-cols-3">
      {keys.map((k) => { const p = plans[k], best = k === "professional", [icon, tone] = look[k]; return (
        <li key={k} data-tilt="" className={`card3d flex flex-col items-center rounded-3xl border-2 bg-white p-8 text-center ${best ? "border-blue-500" : "border-slate-200"}`}>
          <Icon3D icon={icon} tone={tone} /><h2 className="mt-3 text-2xl font-bold">{p.name}</h2><p className="mt-1 min-h-12">{p.summary}</p>
          <p className="mt-4 font-display text-5xl font-extrabold tabular-nums text-navy-900">{p.monthly ? `$${p.monthly}` : "Custom"}</p>
          <p className="mb-6 mt-1 text-slate-600">{p.monthly ? <>per facility, per month<br />Up to {p.maxResidents} residents</> : <>Priced for your organization<br />Any number of residents</>}</p>
          <LinkButton className="mt-auto w-full" variant={best ? "primary" : "secondary"} href={p.monthly ? "/start-trial" : "/contact?topic=sales"}>{p.monthly ? "Start free trial" : "Contact sales"}</LinkButton>
          {p.monthly && <p className="mt-3 text-sm text-slate-600">Or ${p.monthly * 10} a year, with 2 months free</p>}
        </li>); })}
    </ul><div className="mt-10"><TrialNote /></div></div>
    <Section look="mist" title="What each plan includes" lead="Each plan includes everything in the one before it."><div className="space-y-14">{sets.map(([t, n]) => <div key={t}><h3 className="mb-6 text-center text-2xl font-bold">{t}</h3><ul className={`flex flex-wrap justify-center gap-4 *:w-full sm:*:w-[calc(50%-0.5rem)] ${n === 3 ? "" : "lg:*:w-[calc(33.333%-0.7rem)]"}`}>{comparison.filter((r) => first(r) === n).map((r) => <CheckCard key={r[0]} planned={r[4]}><span>{r[0]}</span>{r[4] && <Status tone="neutral">Planned</Status>}</CheckCard>)}</ul></div>)}</div></Section>
    <Section title="Work out your price" lead="Move the sliders to match your homes."><Calculator /></Section>
    <PaymentSection look="mist" /><Faq items={pricingFaq} title="Pricing questions" /><FinalCta />
  </>);
}
