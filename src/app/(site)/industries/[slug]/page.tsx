import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FinalCta, PageIntro, RuleList, wrap } from "@/components/site/parts";
import { PreviewTable } from "@/components/site/preview-table";
import { industries } from "@/content/industries";
import { moduleBySlug } from "@/content/modules";

type Props = { params: Promise<{ slug: string }> };
const find = (slug: string) => industries.find((i) => i.slug === slug);
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const i = find((await params).slug);
  return i ? { title: i.name, description: `${i.headline}. CareSync for ${i.name.toLowerCase()}.`, alternates: { canonical: `/industries/${i.slug}` } } : {};
}
export default async function IndustryPage({ params }: Props) {
  const i = find((await params).slug);
  if (!i) notFound();
  const mods = i.modules.map((s) => moduleBySlug.get(s)!);
  return (<>
    <PageIntro title={i.headline}><p className="mb-3 font-semibold text-navy-900">CareSync for {i.name}</p>{i.intro}</PageIntro>
    <section className={`${wrap} grid gap-10 pb-16 lg:grid-cols-[1fr_2fr]`}><div><h2 className="mb-4 text-2xl">The work it’s shaped around</h2><ul className="space-y-3">{i.workflows.map((w) => <li key={w} className="border-l-2 border-teal-500 pl-4">{w}</li>)}</ul></div><PreviewTable preview={mods[0]!.preview} /></section>
    <section className="bg-slate-50 py-16"><div className={`${wrap} grid gap-8 lg:grid-cols-[1fr_2fr]`}><h2 className="text-2xl">Where to start</h2><ul className="divide-y divide-slate-200 border-y border-slate-200">{mods.map((m) => <li key={m.slug} className="grid gap-1 py-4 sm:grid-cols-[15rem_1fr] sm:gap-6"><Link className="font-medium text-blue-600 underline underline-offset-4" href={`/product/${m.slug}`}>{m.name}</Link><span>{m.summary}</span></li>)}</ul></div></section>
    <section className={`${wrap} grid gap-8 py-16 lg:grid-cols-[1fr_2fr]`}><div><h2 className="text-2xl">Rules to know</h2><p className="mt-2 text-[0.9375rem] text-slate-600">General information, not legal advice.</p></div><RuleList rules={i.rules} /></section>
    <section className={`${wrap} pb-20`}><h2 className="mb-6 text-2xl">How getting started works</h2><ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{i.onboarding.map((o, n) => <li key={o} className="border-t-2 border-navy-900 pt-3"><span className="font-display text-xl font-semibold text-navy-900">{n + 1}</span><p>{o}</p></li>)}</ol></section>
    <FinalCta />
  </>);
}
