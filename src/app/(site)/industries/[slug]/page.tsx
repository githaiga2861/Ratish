import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Card, Cards, CheckCard, FinalCta, PageIntro, RuleCards, Section } from "@/components/site/parts";
import { PreviewCards } from "@/components/site/preview-table";
import { industries } from "@/content/industries";
import { moduleBySlug } from "@/content/modules";
import { generic, industryLook, moduleLook } from "@/content/visuals";

type Props = { params: Promise<{ slug: string }> };
const find = (slug: string) => industries.find((i) => i.slug === slug);
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const i = find((await params).slug);
  return i ? { title: i.name, description: `${i.headline}. CareSync for ${i.name.toLowerCase()}.`, alternates: { canonical: `/industries/${i.slug}` } } : {};
}
export default async function IndustryPage({ params }: Props) {
  const i = find((await params).slug);
  if (!i) notFound();
  const mods = i.modules.map((s) => moduleBySlug.get(s)!), [icon, tone, photo] = industryLook[i.slug]!;
  return (<>
    <PageIntro title={i.headline} icon={icon} tone={tone} photo={photo} actions><p className="mb-3 font-display text-xl font-bold text-navy-900">CareSync for {i.name}</p>{i.intro}</PageIntro>
    <Section title="Shaped around your work"><ul className="grid gap-4 sm:grid-cols-2">{i.workflows.map((w) => <CheckCard key={w}>{w}</CheckCard>)}</ul><div className="mt-12"><PreviewCards preview={mods[0]!.preview} /></div></Section>
    <Section look="mist" title="Where to start"><Cards>{mods.map((m) => { const [ic, t] = moduleLook[m.slug]!; return <Card key={m.slug} icon={ic} tone={t} title={m.name} href={`/product/${m.slug}`} action="Learn more">{m.summary}</Card>; })}</Cards></Section>
    <Section title="Rules to know" lead="General information, not legal advice."><RuleCards rules={i.rules} /></Section>
    <Section look="navy" title="Getting started, step by step"><ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{i.onboarding.map((o, n) => <Card key={o} icon={generic[n]![0]} tone={generic[n]![1]} title={`Step ${n + 1}`}>{o}</Card>)}</ol></Section>
    <FinalCta />
  </>);
}
