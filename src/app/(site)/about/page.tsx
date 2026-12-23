import { FileText, Lightbulb, Rocket } from "lucide-react";
import type { Metadata } from "next";
import { Card, Cards, CheckCard, FinalCta, PageIntro, Section } from "@/components/site/parts";
export const metadata: Metadata = { title: "About", description: "CareSync began inside a working Washington Adult Family Home." };
export default function About() {
  return (<>
    <PageIntro title="It started with one home’s own paperwork" photo="house">CareSync began in a working Adult Family Home in Washington.</PageIntro>
    <Section title="Our story"><Cards><Card icon={FileText} photo="notes" title="The need">The team needed notes, incident reports, care plans, receipts and nurse delegation in one place. So they built a portal and used it every day.</Card><Card icon={Lightbulb} tone="gold" photo="tea" title="The lessons">A note must never disappear because the internet dropped. A tired caregiver needs one clear button, not a menu.</Card><Card icon={Rocket} tone="teal" photo="team" title="What’s next">CareSync rebuilds those lessons for any care organization. We begin with homes like ours and add larger settings as each part proves itself.</Card></Cards></Section>
    <Section look="mist" title="What we hold to"><ul className="grid gap-4 sm:grid-cols-2">{["Only real numbers and real quotes on this site", "Clinical features reviewed by a qualified nurse before real use", "Your records stay readable, whatever happens to your subscription", "If something isn’t finished, we say so"].map((x) => <CheckCard key={x}>{x}</CheckCard>)}</ul></Section>
    <FinalCta />
  </>);
}
