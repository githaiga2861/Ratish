import type { Metadata } from "next";
import { FinalCta, PageIntro, wrap } from "@/components/site/parts";
export const metadata: Metadata = { title: "About", description: "CareSync began inside a working Washington Adult Family Home." };
export default function About() {
  return (<>
    <PageIntro title="It started with one home’s own paperwork" />
    <div className={`${wrap} grid gap-12 pb-20 lg:grid-cols-[2fr_1fr]`}>
      <div className="max-w-prose space-y-5 text-lg leading-8">
        <p>CareSync began in a working Adult Family Home in Washington. The team there needed progress notes, incident reports, care plans, receipts and nurse delegation in one place, so they built a portal and used it every day.</p>
        <p>Daily use taught us what matters. A note must never disappear because the internet dropped. A receipt number has to be right the first time. A caregiver at the end of a long shift needs one clear button, not a menu.</p>
        <p>CareSync takes those lessons and rebuilds them for any care organization. We begin with homes like ours, and add larger settings as each part proves itself.</p>
      </div>
      <aside><h2 className="mb-3 text-xl">What we hold to</h2><ul className="divide-y divide-slate-200 border-y border-slate-200">{["Only real numbers and real quotes on this site", "Clinical features reviewed by a qualified nurse before release", "Your records stay readable, whatever happens to your subscription", "If something isn’t finished, we say so"].map((x) => <li key={x} className="py-3">{x}</li>)}</ul></aside>
    </div><FinalCta />
  </>);
}
