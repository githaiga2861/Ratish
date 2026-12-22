import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FinalCta, JsonLd, PageIntro, textLink, wrap } from "@/components/site/parts";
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
    <div className={`${wrap} pb-20`}><div className="max-w-prose space-y-10 text-lg leading-8">{a.sections.map((s) => <section key={s.heading}><h2 className="mb-3 text-2xl">{s.heading}</h2>{s.body && <p>{s.body}</p>}{s.items && <ul className="mt-3 list-disc space-y-2 pl-6 marker:text-teal-500">{s.items.map((i) => <li key={i}>{i}</li>)}</ul>}</section>)}
      <section className="border-t border-slate-200 pt-6 text-base"><h2 className="mb-2 text-lg">Official sources</h2><ul className="space-y-1">{a.sources.map((s) => <li key={s.href}><a className={textLink} href={s.href}>{s.title}</a></li>)}</ul></section></div></div><FinalCta /></article>);
}
