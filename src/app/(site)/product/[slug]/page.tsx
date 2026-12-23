import { CircleAlert, Lightbulb } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card, Cards, CheckCard, Faq, FinalCta, InDevelopment, PageIntro, RuleCards, Section } from "@/components/site/parts";
import { PreviewCards } from "@/components/site/preview-table";
import { ShiftDemo } from "@/components/site/shift-demo";
import { moduleBySlug } from "@/content/modules";
import { moduleLook } from "@/content/visuals";

type Props = { params: Promise<{ slug: string }> };
const list = "flex flex-wrap justify-center gap-4 *:w-full sm:*:w-[calc(50%-0.5rem)] lg:*:w-[calc(33.333%-0.7rem)]";
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const m = moduleBySlug.get((await params).slug);
  return m ? { title: m.name, description: m.summary, alternates: { canonical: `/product/${m.slug}` } } : {};
}
export default async function ModulePage({ params }: Props) {
  const m = moduleBySlug.get((await params).slug);
  if (!m) notFound();
  const [icon, tone, photo] = moduleLook[m.slug]!;
  return (<>
    <PageIntro title={m.name} icon={icon} tone={tone} photo={photo} actions>{m.summary}<InDevelopment /></PageIntro>
    <Section title="Why it matters"><Cards wide><Card icon={CircleAlert} tone="gold" title="The problem">{m.problem}</Card><Card icon={Lightbulb} tone="teal" title="How CareSync helps">{m.solution}</Card></Cards></Section>
    <Section look="mist" title="See it">{m.slug === "medication-management" ? <ShiftDemo /> : <PreviewCards preview={m.preview} />}</Section>
    <Section title="What you can use now"><ul className={list}>{m.features.map((f) => <CheckCard key={f}>{f}</CheckCard>)}</ul>{m.planned.length > 0 && <><h3 className="mb-6 mt-14 text-center text-2xl font-bold">Still planned</h3><ul className={list}>{m.planned.map((f) => <CheckCard key={f} planned>{f}</CheckCard>)}</ul></>}</Section>
    <Section look="mist" title="How it connects"><Cards>{m.connects.map(([slug, how]) => { const [i, t] = moduleLook[slug]!; return <Card key={slug} icon={i} tone={t} title={moduleBySlug.get(slug)!.name} href={`/product/${slug}`} action="Learn more">{how}</Card>; })}</Cards></Section>
    {m.rules && <Section title="Rules this relates to" lead="Washington, checked December 22, 2026. General information, not legal advice."><RuleCards rules={m.rules} /></Section>}
    <Faq items={m.faq} />
    <FinalCta />
  </>);
}
