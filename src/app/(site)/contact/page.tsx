import { Mail } from "lucide-react";
import type { Metadata } from "next";
import { ContactForm } from "@/components/site/lead-forms";
import { PageIntro, wrap } from "@/components/site/parts";
import { topics } from "@/lib/options";
export const metadata: Metadata = { title: "Contact", description: "Ask about plans, security or your account." };
export default async function Contact({ searchParams }: { searchParams: Promise<{ topic?: string }> }) {
  const { topic } = await searchParams;
  return <><PageIntro title="Contact us" icon={Mail}>Ask about plans, security or your account. We reply by email.</PageIntro><div className={`${wrap} pb-20`}><div className="card3d relative mx-auto max-w-xl rounded-3xl border border-slate-200 bg-white p-7 sm:p-10"><ContactForm topic={topic && topic in topics ? topic : "product"} /></div></div></>;
}
