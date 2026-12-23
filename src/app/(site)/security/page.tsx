import { Archive, CloudCog, CreditCard, Database, LifeBuoy, ShieldAlert, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Card, Cards, CheckCard, FinalCta, PageIntro, Section, textLink } from "@/components/site/parts";
import { vendors } from "@/content/site";
export const metadata: Metadata = { title: "Security & compliance", description: "How CareSync separates, protects and logs care records, and what is still to do." };
const now = ["Each organization’s records are kept apart inside the database, and automated tests try to break that", "Two-step sign-in for administrators, managers, nurses and billing staff", "Accounts lock for 30 minutes after five wrong passwords", "Inactive sessions sign out by themselves", "Every change is logged with the person, time and values, and the log can’t be edited", "Removed staff lose access on their next click"];
const before = ["Signed privacy agreements (BAAs) with our hosting companies", "A signed agreement with each customer", "An independent security review", "A practiced restore from backup", "Confirmed storage in the United States"];
const icons = [[Database, "teal"], [CloudCog, "blue"], [CreditCard, "gold"]] as const, list = "flex flex-wrap justify-center gap-4 *:w-full sm:*:w-[calc(50%-0.5rem)] lg:*:w-[calc(33.333%-0.7rem)]";
export default function Security() {
  return (<>
    <PageIntro title="How we protect your records" icon={ShieldCheck} tone="navy">CareSync is designed around the HIPAA safeguards. We won’t call it HIPAA compliant, or accept real resident information, until everything on the second list is done.</PageIntro>
    <Section title="Built and tested"><ul className={list}>{now.map((x) => <CheckCard key={x}>{x}</CheckCard>)}</ul></Section>
    <Section look="mist" title="Before the first real resident" lead="What we still have to finish."><ul className={list}>{before.map((x) => <CheckCard key={x} planned>{x}</CheckCard>)}</ul></Section>
    <Section title="Companies we plan to use" lead="We’ll tell customers before adding a company that handles resident information."><Cards>{vendors.map(([n, what, phi], i) => <Card key={n} icon={icons[i]![0]} tone={icons[i]![1]} title={n}><p>{what}</p><p className="mt-3 text-sm text-slate-600">Resident information</p><p className="font-medium text-navy-900">{phi}</p></Card>)}</Cards></Section>
    <Section look="mist" title="Your records, your rights"><Cards><Card icon={Archive} title="Keeping records">Clinical records are archived, not deleted. If a subscription ends, they stay readable.</Card><Card icon={LifeBuoy} tone="teal" title="If something goes wrong">We investigate, contain the problem and tell affected customers, as our agreement and the law require.</Card><Card icon={ShieldAlert} tone="gold" title="Report a weakness">Use the <Link className={textLink} href="/contact?topic=security">contact form</Link>. Please don’t open anyone’s records, and give us time to fix it.</Card></Cards></Section>
    <FinalCta />
  </>);
}
