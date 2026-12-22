import type { Metadata } from "next";
import Link from "next/link";
import { FinalCta, PageIntro, textLink, wrap } from "@/components/site/parts";
import { Table } from "@/components/ui";
import { vendors } from "@/content/site";
export const metadata: Metadata = { title: "Security & compliance", description: "How CareSync separates, protects and logs care records, and what is still to do." };
const now = ["Each organization’s records are separated by rules inside the database, and automated tests try to break that separation", "Administrators, managers, nurses and billing staff must use two-step sign-in", "Accounts lock for 30 minutes after five wrong passwords", "Inactive sessions sign out by themselves", "Changes are logged with the person, time and values, in a log that can’t be edited", "Removing someone’s access takes effect on their next click"];
const before = ["Signed business associate agreements with our hosting providers", "A signed agreement with each customer", "An independent security review and penetration test", "A practiced restore from backup", "Confirmed storage in the United States"];
export default function Security() {
  return (<>
    <PageIntro title="What protects your records, and what we still have to do">CareSync is designed around the HIPAA safeguards. We won’t call it HIPAA compliant, or accept real resident information, until everything in the second list is finished.</PageIntro>
    <div className={`${wrap} grid gap-12 pb-16 md:grid-cols-2`}>{[["Built and tested", now], ["Before the first real resident", before]].map(([t, l]) => <section key={t as string}><h2 className="mb-4 text-2xl">{t as string}</h2><ul className="divide-y divide-slate-200 border-y border-slate-200">{(l as string[]).map((x) => <li key={x} className="py-3">{x}</li>)}</ul></section>)}</div>
    <section className="bg-slate-50 py-16"><div className={wrap}><h2 className="mb-2 text-2xl">Companies we plan to use</h2><p className="mb-6 max-w-2xl">We’ll keep this list current and tell customers before adding a company that handles resident information.</p><Table label="Subprocessors" head={["Company", "What for", "Resident information"]}>{vendors.map((v) => <tr key={v[0]} className="bg-white">{v.map((c) => <td key={c}>{c}</td>)}</tr>)}</Table></div></section>
    <div className={`${wrap} grid gap-12 py-16 md:grid-cols-3`}>
      <section><h2 className="mb-2 text-xl">Keeping records</h2><p>Clinical records are archived, not deleted. If a subscription ends, they stay readable.</p></section>
      <section><h2 className="mb-2 text-xl">If something goes wrong</h2><p>We will investigate, contain the problem, and notify affected customers as our agreement and the law require.</p></section>
      <section id="report"><h2 className="mb-2 text-xl">Report a weakness</h2><p>Tell us what you found through the <Link className={textLink} href="/contact?topic=security">contact form</Link>. Please don’t open anyone’s records, and give us time to fix it.</p></section>
    </div><FinalCta />
  </>);
}
