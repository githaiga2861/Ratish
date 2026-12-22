import type { Metadata } from "next";
import Link from "next/link";
import { NewsletterForm } from "@/components/site/lead-forms";
import { PageIntro, wrap } from "@/components/site/parts";
import { articles } from "@/content/articles";
export const metadata: Metadata = { title: "Resources", description: "Plain guides to Washington care rules, with links to the official text." };
export default function Resources() {
  return (<><PageIntro title="Plain guides to the rules you work with">Each guide links to the official text and shows when we last checked it.</PageIntro>
    <div className={`${wrap} grid gap-14 pb-20 lg:grid-cols-[2fr_1fr]`}><ul className="divide-y divide-slate-200 border-y border-slate-200">{articles.map((a) => <li key={a.slug} className="py-6"><h2 className="text-xl"><Link className="underline-offset-4 hover:text-blue-600 hover:underline" href={`/resources/${a.slug}`}>{a.title}</Link></h2><p className="mt-1">{a.summary}</p></li>)}</ul>
      <aside className="relative"><h2 className="mb-1 text-xl">New guides by email</h2><p className="mb-5">Only when we publish something useful.</p><NewsletterForm /></aside></div></>);
}
