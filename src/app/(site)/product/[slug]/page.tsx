import { Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Faq, FinalCta, InDevelopment, PageIntro, RuleList, textLink, wrap } from "@/components/site/parts";
import { PreviewTable } from "@/components/site/preview-table";
import { ShiftDemo } from "@/components/site/shift-demo";
import { moduleBySlug } from "@/content/modules";

type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const m = moduleBySlug.get((await params).slug);
  return m ? { title: m.name, description: m.summary, alternates: { canonical: `/product/${m.slug}` } } : {};
}
export default async function ModulePage({ params }: Props) {
  const m = moduleBySlug.get((await params).slug);
  if (!m) notFound();
  return (<>
    <PageIntro title={m.name}>{m.summary}<InDevelopment /></PageIntro>
    <div className={wrap}>{m.slug === "medication-management" ? <ShiftDemo /> : <PreviewTable preview={m.preview} />}</div>
    <section className={`${wrap} grid gap-10 py-16 md:grid-cols-2`}>
      <div><h2 className="mb-3 text-2xl">The problem</h2><p className="max-w-prose text-lg leading-8">{m.problem}</p></div>
      <div><h2 className="mb-3 text-2xl">What CareSync does</h2><p className="max-w-prose text-lg leading-8">{m.solution}</p></div>
    </section>
    <section className="bg-slate-50 py-16"><div className={`${wrap} grid gap-8 lg:grid-cols-[1fr_2fr]`}><h2 className="text-2xl">What you can use now</h2><ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">{m.features.map((f) => <li key={f} className="flex gap-3"><Check size={20} className="mt-0.5 shrink-0 text-success" aria-hidden />{f}</li>)}</ul>{m.planned.length > 0 && <><h2 className="text-2xl">Still planned</h2><ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">{m.planned.map((f) => <li key={f}>{f}</li>)}</ul></>}</div></section>
    <section className={`${wrap} grid gap-8 py-16 lg:grid-cols-[1fr_2fr]`}><h2 className="text-2xl">How it connects</h2><dl className="divide-y divide-slate-200 border-y border-slate-200">{m.connects.map(([slug, how]) => <div key={slug} className="grid gap-1 py-4 sm:grid-cols-[15rem_1fr] sm:gap-6"><dt><Link className={textLink} href={`/product/${slug}`}>{moduleBySlug.get(slug)!.name}</Link></dt><dd>{how}</dd></div>)}</dl></section>
    {m.rules && <section className={`${wrap} grid gap-8 pb-16 lg:grid-cols-[1fr_2fr]`}><div><h2 className="text-2xl">Rules this relates to</h2><p className="mt-2 text-[0.9375rem] text-slate-600">Washington, checked December 22, 2026. General information, not legal advice.</p></div><RuleList rules={m.rules} /></section>}
    <div className="border-t border-slate-200"><Faq items={m.faq} /></div>
    <FinalCta />
  </>);
}
