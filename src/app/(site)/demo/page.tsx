import type { Metadata } from "next";
import { DemoForm } from "@/components/site/lead-forms";
import { PageIntro, wrap } from "@/components/site/parts";
export const metadata: Metadata = { title: "Request a demo", description: "See CareSync with someone who can answer your questions." };
export default function Demo() {
  return <><PageIntro title="See CareSync with your questions answered">Tell us how your home or agency runs, and we’ll show you the parts that matter to you.</PageIntro><div className={`${wrap} pb-20`}><div className="relative max-w-lg"><DemoForm /></div></div></>;
}
