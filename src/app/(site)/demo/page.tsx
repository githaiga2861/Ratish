import { Presentation } from "lucide-react";
import type { Metadata } from "next";
import { DemoForm } from "@/components/site/lead-forms";
import { PageIntro, wrap } from "@/components/site/parts";
export const metadata: Metadata = { title: "Request a demo", description: "See CareSync with someone who can answer your questions." };
export default function Demo() {
  return <><PageIntro title="See CareSync with your questions answered" icon={Presentation} tone="teal">Tell us how your home or agency runs, and we’ll show you the parts that matter to you.</PageIntro><div className={`${wrap} pb-20`}><div className="card3d relative mx-auto max-w-xl rounded-3xl border border-slate-200 bg-white p-7 sm:p-10"><DemoForm /></div></div></>;
}
