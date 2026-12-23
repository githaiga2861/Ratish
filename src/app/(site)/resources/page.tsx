import { ClipboardCheck, DoorOpen, Syringe } from "lucide-react";
import type { Metadata } from "next";
import { NewsletterForm } from "@/components/site/lead-forms";
import { Card, Cards, PageIntro, Section } from "@/components/site/parts";
import { articles } from "@/content/articles";
export const metadata: Metadata = { title: "Resources", description: "Plain guides to Washington care rules, with links to the official text." };
const look = [[DoorOpen, "gold", "house"], [Syringe, "teal", "checkup"], [ClipboardCheck, "navy", "notes"]] as const;
export default function Resources() {
  return (<><PageIntro title="Plain guides to the rules">Each guide links to the official text and shows when we last checked it.</PageIntro>
    <Section look="mist" title="Guides"><Cards>{articles.map((a, i) => <Card key={a.slug} icon={look[i % 3]![0]} tone={look[i % 3]![1]} photo={look[i % 3]![2]} title={a.title} href={`/resources/${a.slug}`} action="Read the guide">{a.summary}</Card>)}</Cards></Section>
    <Section title="New guides by email" lead="Only when we publish something useful."><div className="card3d relative mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-7"><NewsletterForm /></div></Section></>);
}
