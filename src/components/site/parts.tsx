import Link from "next/link";
import { LinkButton } from "@/components/ui/link-button";
import type { Faq as FaqItems, Rule } from "@/content/types";

export const wrap = "mx-auto w-full max-w-6xl px-5 lg:px-8";
export const textLink = "font-medium text-blue-600 underline underline-offset-4 hover:text-navy-900";

export function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
export function Faq({ items, title = "Questions" }: { items: FaqItems; title?: string }) {
  return (
    <section className={`${wrap} grid gap-8 py-16 lg:grid-cols-[1fr_2fr]`}>
      <h2 className="text-3xl">{title}</h2>
      <div className="divide-y divide-slate-200 border-y border-slate-200">
        {items.map(([q, a]) => (
          <details key={q} className="group py-1">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 font-semibold text-navy-900 [&::-webkit-details-marker]:hidden">{q}<span aria-hidden className="text-xl font-normal text-slate-500 group-open:rotate-45">+</span></summary>
            <p className="max-w-prose pb-4">{a}</p>
          </details>
        ))}
      </div>
      <JsonLd data={{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: items.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }} />
    </section>
  );
}
export function RuleList({ rules }: { rules: Rule[] }) {
  return (
    <dl className="divide-y divide-slate-200 border-y border-slate-200">
      {rules.map((r) => (
        <div key={r.cite} className="grid gap-1 py-4 sm:grid-cols-[15rem_1fr] sm:gap-6">
          <dt>{r.href.startsWith("/") ? <Link className={textLink} href={r.href}>{r.cite}</Link> : <a className={textLink} href={r.href}>{r.cite}</a>}</dt><dd>{r.text}</dd>
        </div>
      ))}
    </dl>
  );
}
export function FinalCta({ title = "See it with your own home in mind" }: { title?: string }) {
  return (
    <section className="bg-navy-900">
      <div className={`${wrap} flex flex-col items-start justify-between gap-8 py-16 lg:flex-row lg:items-center`}>
        <div><h2 className="max-w-xl text-3xl text-white">{title}</h2><p className="mt-3 text-slate-300">30 days free. No card needed.</p></div>
        <div className="flex flex-wrap gap-3"><LinkButton href="/start-trial">Start free trial</LinkButton><LinkButton href="/demo" variant="onDark">Request a demo</LinkButton></div>
      </div>
    </section>
  );
}
export function PageIntro({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className={`${wrap} pb-10 pt-14 lg:pt-20`}><h1 className="max-w-3xl text-4xl leading-tight sm:text-5xl sm:leading-[1.1]">{title}</h1>{children && <div className="mt-5 max-w-2xl text-lg leading-8">{children}</div>}</div>;
}
export function InDevelopment() {
  return <p className="mt-5 max-w-2xl border-l-4 border-warning-500 bg-warning-50 px-4 py-3 text-[0.9375rem] text-slate-700"><strong className="font-semibold text-navy-900">For trial use with invented residents.</strong> CareSync isn’t ready for real resident records yet. The examples here show demo data.</p>;
}
