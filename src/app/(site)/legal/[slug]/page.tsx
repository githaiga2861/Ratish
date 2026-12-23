import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageIntro, wrap } from "@/components/site/parts";
import { legal } from "@/content/legal";
type Props = { params: Promise<{ slug: string }> };
const find = (slug: string) => legal.find((l) => l.slug === slug);
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const l = find((await params).slug);
  return l ? { title: l.name, description: l.summary, robots: { index: false } } : {};
}
export default async function LegalPage({ params }: Props) {
  const l = find((await params).slug);
  if (!l) notFound();
  return (<><PageIntro title={l.name}>{l.summary}<p className="mt-6 rounded-2xl border border-warning-500/40 bg-warning-50 px-5 py-3.5 text-base"><strong className="text-navy-900">Draft.</strong> This text is waiting for attorney review and is not yet in force.</p></PageIntro>
    <div className={`${wrap} pb-20`}><div className="mx-auto max-w-3xl space-y-5">{l.sections.map(([h, b]) => <section key={h} className="card3d rounded-2xl border border-slate-200 bg-white p-7 text-center"><h2 className="mb-2 text-xl font-bold">{h}</h2><p className="leading-7">{b}</p></section>)}</div></div></>);
}
