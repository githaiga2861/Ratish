import type { Metadata } from "next";
import Link from "next/link";
import { SignUpForm } from "@/components/site/lead-forms";
import { PageIntro, textLink, wrap } from "@/components/site/parts";
export const metadata: Metadata = { title: "Start free trial", description: "Try CareSync for 30 days. No card needed." };
export default function StartTrial() {
  return (<><PageIntro title="Try CareSync free for 30 days">Create your account, confirm your email, and set up your first home.</PageIntro>
    <div className={`${wrap} grid gap-14 pb-20 lg:grid-cols-[3fr_2fr]`}><div className="relative max-w-lg"><SignUpForm /><p className="mt-5 text-sm text-slate-600">We use this to create your account. See the <Link className={textLink} href="/legal/privacy">privacy policy</Link>.</p></div>
      <aside><h2 className="mb-3 text-xl">What to expect</h2><ul className="divide-y divide-slate-200 border-y border-slate-200">{["No card, and no charge when the trial ends", "Your 30 days start when you confirm your email", "Use invented residents for now. Real records come after we sign an agreement with you.", "CareSync is being released in parts, so some product pages describe what is still to come"].map((x) => <li key={x} className="py-3">{x}</li>)}</ul></aside></div></>);
}
