import type { Metadata } from "next";
import { Card, Cards, FinalCta, InDevelopment, PageIntro, Section } from "@/components/site/parts";
import { groups, modules } from "@/content/modules";
import { moduleLook } from "@/content/visuals";
export const metadata: Metadata = { title: "Platform", description: "Sixteen connected parts covering care, team, business and oversight." };
const lead = { Care: "Everything about the resident.", Team: "Everyone who looks after them.", Business: "The money, the numbers and the families.", Oversight: "Proof that the work was done." };
export default function Product() {
  return (<>
    <PageIntro title="Everything your home runs on, connected" photo="wheelchair" actions>Start with the parts you need. They share the same residents, staff and dates.<InDevelopment /></PageIntro>
    {groups.map((g, i) => <Section key={g} look={i % 2 ? "white" : "mist"} title={g} lead={lead[g]}><Cards wide={modules.filter((m) => m.group === g).length % 3 !== 0}>{modules.filter((m) => m.group === g).map((m) => { const [icon, tone, photo] = moduleLook[m.slug]!; return <Card key={m.slug} icon={icon} tone={tone} photo={photo} title={m.name} href={`/product/${m.slug}`} action="Learn more">{m.summary}</Card>; })}</Cards></Section>)}
    <FinalCta />
  </>);
}
