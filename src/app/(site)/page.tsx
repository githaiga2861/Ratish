import Link from "next/link";
import { Calculator } from "@/components/site/calculator";
import { Faq, FinalCta, JsonLd, textLink, wrap } from "@/components/site/parts";
import { ShiftDemo } from "@/components/site/shift-demo";
import { TabDemos } from "@/components/site/tab-demos";
import { LinkButton } from "@/components/ui/link-button";
import { groups, modules } from "@/content/modules";
import { homeFaq } from "@/content/site";

const roles = [
  ["Owners and administrators", "Know which bed is open, who is on shift and what an inspector would ask for, without calling the home."],
  ["Nurses", "See abnormal vitals, refusals and supervision dates across every home you serve, the most urgent first."],
  ["Caregivers", "Open your phone, see your residents, and finish charting before the shift ends."],
  ["Billing", "Send invoices that already account for the hospital stay and the mid-month move-in."],
];
const journey = [
  ["First call", "A family or discharge planner asks about a bed."], ["Tour", "The visit is booked and followed up."],
  ["Assessment", "A nurse records needs and risks."], ["Admission", "The family signs the packet online."],
  ["Care plan", "Needs become goals and shift tasks."], ["Daily care", "Doses, notes and vitals, as they happen."],
  ["Billing", "Stay dates and rates produce the invoice."], ["Inspection", "The records are already in order."],
];

export default function Home() {
  return (
    <>
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [{ "@type": "Organization", name: "CareSync", slogan: "Every Team. Every Task. In Sync." }, { "@type": "SoftwareApplication", name: "CareSync", applicationCategory: "BusinessApplication", operatingSystem: "Web" }] }} />
      <section className="bg-blue-50">
        <div className={`${wrap} pb-14 pt-12 lg:pb-20 lg:pt-16`}>
          <div className="grid items-end gap-x-12 gap-y-5 lg:grid-cols-[7fr_5fr]">
            <h1 className="text-[2.5rem] leading-[1.08] sm:text-6xl">The operating system for modern care organizations</h1>
            <div>
              <p className="text-lg leading-8">Clinical records, medication, care plans, staffing, billing and compliance. What one person records, the whole team can act on.</p>
              <div className="mt-6 flex flex-wrap gap-3"><LinkButton href="/start-trial">Start free trial</LinkButton><LinkButton href="/product" variant="secondary">Explore the platform</LinkButton></div>
              <p className="mt-3 text-[0.9375rem] text-slate-600">30 days, no card needed</p>
            </div>
          </div>
          <div className="mt-12"><ShiftDemo /></div>
        </div>
      </section>

      <section className="border-b border-slate-200"><p className={`${wrap} py-8 font-display text-xl font-semibold text-navy-900`}>Built inside a working Washington Adult Family Home. <Link className={textLink} href="/about">Read the story</Link></p></section>

      <section className={`${wrap} grid gap-10 py-20 lg:grid-cols-[1fr_2fr]`}>
        <div><h2 className="text-3xl">One record underneath everything</h2><p className="mt-4 max-w-sm">Each part works with the others, so a hospital stay updates the med pass, the schedule and the invoice. CareSync is being built in stages, and every page says where it stands.</p></div>
        <div className="grid gap-x-10 gap-y-10 sm:grid-cols-2">
          {groups.map((g) => <div key={g}><h3 className="border-b border-navy-900 pb-2 text-lg">{g}</h3><ul className="divide-y divide-slate-200">{modules.filter((m) => m.group === g).map((m) => <li key={m.slug} className="py-3"><Link className="font-semibold text-navy-900 underline-offset-4 hover:text-blue-600 hover:underline" href={`/product/${m.slug}`}>{m.name}</Link><p className="text-[0.9375rem]">{m.summary}</p></li>)}</ul></div>)}
        </div>
      </section>

      <section className="bg-slate-50 py-20"><div className={wrap}><h2 className="mb-3 text-3xl">Try a few minutes of the job</h2><p className="mb-8 max-w-2xl">These are real CareSync components with invented residents. Nothing you type is sent anywhere.</p><TabDemos /></div></section>

      <section className={`${wrap} py-20`}>
        <h2 className="mb-10 max-w-xl text-3xl">Less chasing, whatever your job is</h2>
        <dl className="grid gap-x-12 gap-y-8 md:grid-cols-2">{roles.map(([r, t]) => <div key={r}><dt className="font-display text-xl font-semibold text-navy-900">{r}</dt><dd className="mt-1 max-w-md">{t}</dd></div>)}</dl>
      </section>

      <section className="bg-navy-900 py-20 text-slate-200"><div className={wrap}>
        <h2 className="mb-10 max-w-xl text-3xl text-white">From first call to inspection day</h2>
        <ol className="grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">{journey.map(([t, d], i) => <li key={t} className="border-t-2 border-teal-500 pt-3"><span className="font-display text-lg font-semibold text-white">{i + 1}. {t}</span><p className="mt-1">{d}</p></li>)}</ol>
      </div></section>

      <section className={`${wrap} grid gap-10 py-20 lg:grid-cols-[1fr_2fr]`}>
        <div><h2 className="text-3xl">Private by design</h2><p className="mt-4"><Link className={textLink} href="/security">How security works</Link></p></div>
        <ul className="grid gap-x-10 gap-y-6 sm:grid-cols-2">{[["Separated in the database", "One organization’s records can’t be read by another, even if a screen has a bug."], ["Everything is logged", "The history of who changed what can’t be edited or removed."], ["Two-step sign-in", "Required for administrators, managers, nurses and billing."], ["Agreements first", "No real resident information until business associate agreements are signed."]].map(([t, d]) => <li key={t}><p className="font-semibold text-navy-900">{t}</p><p>{d}</p></li>)}</ul>
      </section>

      <section className="border-t border-slate-200 py-20"><div className={wrap}><h2 className="mb-3 text-3xl">What would it cost?</h2><p className="mb-8 max-w-2xl">Prices are per facility. <Link className={textLink} href="/pricing">Compare the plans</Link></p><Calculator /></div></section>
      <div className="border-t border-slate-200"><Faq items={homeFaq} /></div>
      <FinalCta />
    </>
  );
}
