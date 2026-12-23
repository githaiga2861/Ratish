import { CalendarCheck, CreditCard, MailCheck, UsersRound } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { SignUpForm } from "@/components/site/lead-forms";
import { Card, Cards, PageIntro, PayMethods, Section, textLink, TrialNote, wrap } from "@/components/site/parts";
import { plans, trialTerms } from "@/content/plans";
export const metadata: Metadata = { title: "Start free trial", description: "Try CareSync free for 30 days. See how the trial works, what it costs afterwards and the payment methods we accept." };
export default function StartTrial() {
  return (<><PageIntro title="Try CareSync free for 30 days"><TrialNote /></PageIntro>
    <div className={`${wrap} pb-20`}><div className="card3d relative mx-auto max-w-xl rounded-3xl border border-slate-200 bg-white p-7 sm:p-10"><h2 className="mb-6 text-center text-2xl font-bold">Create your account</h2><SignUpForm /><p className="mt-5 text-center text-sm text-slate-600">We use this to create your account. See the <Link className={textLink} href="/legal/privacy">privacy policy</Link>.</p></div>
      <div className="mx-auto mt-10 max-w-3xl text-center"><h2 className="mb-5 text-2xl font-bold">Payment methods we accept</h2><PayMethods /><p className="mt-5 text-[0.9375rem] text-slate-600">Plans cost ${plans.essentials.monthly} (Essentials) or ${plans.professional.monthly} (Professional) per facility, per month. {trialTerms.renewal}</p></div></div>
    <Section look="mist" title="How your trial works"><Cards wide><Card icon={MailCheck} title="1. Create your account">Confirm your email and set up two-step sign-in.</Card><Card icon={CreditCard} tone="teal" title="2. Add a payment method">Choose a plan and check out securely with Paddle. You pay $0 today.</Card><Card icon={UsersRound} tone="gold" title="3. Set up your home">Invite your team and try everything. Use invented residents for now.</Card><Card icon={CalendarCheck} tone="navy" title="4. Decide in 30 days">We email you at least 7 days before it ends. Cancel online and pay nothing.</Card></Cards></Section></>);
}
