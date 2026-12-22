import type { Metadata } from "next";
import { ContactForm } from "@/components/site/lead-forms";
import { PageIntro, wrap } from "@/components/site/parts";
import { topics } from "@/lib/options";
export const metadata: Metadata = { title: "Contact", description: "Ask about plans, security or your account." };
export default async function Contact({ searchParams }: { searchParams: Promise<{ topic?: string }> }) {
  const { topic } = await searchParams;
  return <><PageIntro title="Contact us">Ask about plans, security or your account. We reply by email.</PageIntro><div className={`${wrap} pb-20`}><div className="relative max-w-lg"><ContactForm topic={topic && topic in topics ? topic : "product"} /></div></div></>;
}
