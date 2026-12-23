import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCard, FinalCta, JsonLd, PageIntro, RuleCards, Section } from "@/components/site/parts";
import { articles } from "@/content/articles";
import { formatDate } from "@/lib/util";
type Props = { params: Promise<{ slug: string }> };
const find = (slug: string) => articles.find((a) => a.slug === slug);
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const a = find((await params).slug);
  return a ? { title: a.title, description: a.summary, alternates: { canonical: `/resources/${a.slug}` } } : {};
}
export default async function ArticlePage({ params }: Props) {
  const a = find((await params).slug);
  if (!a) notFound();
  return (<article><JsonLd data={{ "@context": "https://schema.org", "@type": "Article", headline: a.title, description: a.summary, dateModified: a.checked, author: { "@type": "Organization", name: "CareSync" } }} />
    <PageIntro title={a.title}>{a.summary}<p className="mt-4 text-base text-slate-600">Rules checked {formatDate(a.checked)}. General information, not legal advice.</p></PageIntro>
    {a.sections.map((s, i) => <Section key={s.heading} look={i % 2 ? "white" : "mist"} title={s.heading} lead={s.body}>{s.items && <ul className="flex flex-wrap justify-center gap-4 *:w-full sm:*:w-[calc(50%-0.5rem)]">{s.items.map((x) => <CheckCard key={x}>{x}</CheckCard>)}</ul>}</Section>)}
    <Section look={a.sections.length % 2 ? "white" : "mist"} title="Official sources"><RuleCards rules={a.sources.map((s) => { const [cite, ...rest] = s.title.split(": "); return { cite: cite!, text: `${rest.join(": ")}.`, href: s.href }; })} /></Section><FinalCta /></article>);
}
