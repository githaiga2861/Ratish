import clsx from "clsx";
import { CalendarCheck, Check, CreditCard, Landmark, MailCheck, ScrollText, Smartphone, Wallet, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { LinkButton } from "@/components/ui/link-button";
import { photos, photoUrl, type PhotoName } from "@/content/photos";
import { payMethods, trialTerms } from "@/content/plans";
import type { Faq as FaqItems, Rule } from "@/content/types";
import { Icon3D, type IconTone } from "./icon3d";

export const wrap = "mx-auto w-full max-w-6xl px-5 lg:px-8";
export const textLink = "font-medium text-blue-600 underline underline-offset-4 hover:text-navy-900";

export function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}
/** The two arcs of the logo, joined by a line. It sits under every title. */
export const SyncRule = ({ dark = false }: { dark?: boolean }) => (
  <span aria-hidden="true" className="sync-rule mt-4 flex items-center justify-center gap-3"><span className={clsx("h-0.5 w-16 rounded-full bg-gradient-to-r from-transparent sm:w-24", dark ? "to-white" : "to-navy-900")} /><svg width="26" height="26" viewBox="0 0 48 48" fill="none" strokeWidth="6" strokeLinecap="round"><path stroke={dark ? "#fff" : "#0B1F3A"} d="M13.43 11.64A14 14 0 1 0 28.03 35.47" /><path stroke="#0FA3A3" d="M34.57 36.36A14 14 0 1 0 19.97 12.53" /></svg><span className="h-0.5 w-16 rounded-full bg-gradient-to-l from-transparent to-teal-500 sm:w-24" /></span>
);
export function Title({ children, lead, dark, id }: { children: ReactNode; lead?: ReactNode; dark?: boolean; id?: string }) {
  return <div id={id} className="mx-auto mb-8 max-w-3xl lg:mb-12 text-center"><h2 className={clsx("text-[2rem] font-extrabold leading-[1.15] sm:text-[2.75rem]", dark && "text-white")}>{children}</h2><SyncRule dark={dark} />{lead && <div className={clsx("mx-auto mt-5 max-w-2xl text-lg leading-8", dark && "text-slate-200")}>{lead}</div>}</div>;
}
export function Section({ title, lead, look = "white", id, children }: { title: ReactNode; lead?: ReactNode; look?: "white" | "mist" | "navy"; id?: string; children: ReactNode }) {
  return <section id={id} className={clsx("py-14 lg:py-24", look === "mist" && "bg-blue-50", look === "navy" && "bg-navy-900")}><div className={wrap}><Title lead={lead} dark={look === "navy"}>{title}</Title>{children}</div></section>;
}
/** Centers whatever number of cards it holds, so a short last row never hangs to one side. */
export const Cards = ({ children, wide = false }: { children: ReactNode; wide?: boolean }) => <ul className={clsx("flex flex-wrap justify-center gap-6 *:w-full", wide ? "lg:*:w-[calc(50%-0.75rem)]" : "sm:*:w-[calc(50%-0.75rem)] lg:*:w-[calc(33.333%-1rem)]")}>{children}</ul>;
export function Photo({ name, className, sizes = "(min-width: 1024px) 33vw, 100vw", eager }: { name: PhotoName; className?: string; sizes?: string; eager?: boolean }) {
  return <span className={clsx("relative block overflow-hidden bg-gradient-to-br from-blue-50 to-teal-500/25", className)}><Image src={photoUrl(name)} alt={photos[name][1]} fill sizes={sizes} className="object-cover" {...(eager ? { loading: "eager" as const, fetchPriority: "high" as const } : {})} /></span>;
}
export function Card({ icon, tone, title, href, photo, badge, children, action, plain }: { icon?: LucideIcon; tone?: IconTone; title?: ReactNode; href?: string; photo?: PhotoName; badge?: ReactNode; children?: ReactNode; action?: string; plain?: boolean }) {
  return (
    <li className="flex">
      <div data-tilt={plain ? undefined : ""} className="card3d relative flex w-full flex-col items-center overflow-hidden rounded-2xl border border-slate-200 bg-white p-7 text-center">
        {photo && <Photo name={photo} className="-mx-7 -mt-7 mb-5 h-48 w-[calc(100%+3.5rem)]" />}
        {icon && <Icon3D icon={icon} tone={tone} size={photo ? 84 : 104} />}
        {badge && <div className="mt-3">{badge}</div>}
        {title && <h3 className="mt-4 text-xl font-bold">{href ? <Link href={href} className="after:absolute after:inset-0 hover:text-blue-600">{title}</Link> : title}</h3>}
        {children && <div className={clsx("w-full leading-7", title && "mt-2")}>{children}</div>}
        {action && <p aria-hidden="true" className="mt-auto pt-4 font-semibold text-blue-600">{action}</p>}
      </div>
    </li>
  );
}
export const CheckCard = ({ children, planned }: { children: ReactNode; planned?: boolean }) => <li className="flex"><div data-tilt="" className="card3d flex w-full flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white p-6 text-center font-medium text-navy-900"><span className={clsx("grid size-10 place-items-center rounded-full", planned ? "bg-slate-100 text-slate-600" : "bg-success-50 text-success")}>{planned ? <CalendarCheck size={20} aria-hidden /> : <Check size={22} strokeWidth={3} aria-hidden />}</span>{children}</div></li>;

const methodIcon = { card: CreditCard, phone: Smartphone, wallet: Wallet } as const;
/** Names every way to pay. The brands' own marks appear inside Paddle's checkout. */
export function PayMethods({ compact = false }: { compact?: boolean }) {
  return <ul aria-label="Payment methods we accept" className="flex flex-wrap justify-center gap-3">{payMethods.map(([name, kind]) => { const I = methodIcon[kind]; return <li key={name} data-tilt="" className={clsx("card3d flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white font-semibold text-navy-900", compact ? "px-3 py-2 text-sm" : "px-5 py-3.5")}><span className={clsx("grid shrink-0 place-items-center rounded-md bg-gradient-to-br text-white shadow-sm", compact ? "h-6 w-9" : "h-8 w-12", kind === "card" ? "from-blue-500 to-navy-700" : kind === "phone" ? "from-navy-700 to-navy-900" : "from-teal-500 to-navy-700")}><I size={compact ? 14 : 18} aria-hidden /></span>{name}</li>; })}</ul>;
}
export const TrialNote = ({ dark }: { dark?: boolean }) => <p className={clsx("mx-auto max-w-xl text-center text-[0.9375rem]", dark ? "text-slate-200" : "text-slate-700")}>{trialTerms.short}</p>;
/** What a customer agrees to, in plain words, next to the ways to pay. */
export function PaymentSection({ look = "white" }: { look?: "white" | "mist" }) {
  return (
    <Section look={look} title="Simple, secure payment" lead="Start with 30 days free. Add a payment method to activate your trial, and pay only if you stay.">
      <Cards><Card icon={CreditCard} title="$0 today">Your payment method is saved securely. You aren’t charged during the 30-day trial.</Card><Card icon={MailCheck} tone="teal" title="A reminder first">You get an email at least 7 days before your trial ends.</Card><Card icon={ScrollText} tone="navy" title="Cancel online">Cancel anytime from your billing page. Cancel during the trial and you pay nothing.</Card></Cards>
      <h3 className="mb-6 mt-14 text-center text-2xl font-bold">Payment methods we accept</h3><PayMethods />
      <p className="mx-auto mt-6 max-w-2xl text-center text-[0.9375rem] text-slate-600">Payments are handled by Paddle, our payment partner and seller of record. CareSync never sees or stores your card number. Apple Pay and Google Pay appear on devices that support them. {trialTerms.renewal}</p>
    </Section>
  );
}
export function Faq({ items, title = "Common questions" }: { items: FaqItems; title?: string }) {
  return (
    <Section look="mist" title={title}>
      <div className="mx-auto max-w-3xl space-y-4">{items.map(([q, a]) => (
        <details key={q} className="card3d group rounded-2xl border border-slate-200 bg-white px-6 py-2 text-center">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-center gap-4 px-8 font-display text-lg font-bold text-navy-900 [&::-webkit-details-marker]:hidden">{q}<span aria-hidden className="absolute right-5 text-2xl font-normal text-blue-600 group-open:rotate-45">+</span></summary>
          <p className="mx-auto max-w-prose pb-5 leading-7">{a}</p>
        </details>))}</div>
      <JsonLd data={{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: items.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }} />
    </Section>
  );
}
export function RuleCards({ rules }: { rules: Rule[] }) {
  return <Cards wide={rules.length % 3 === 1}>{rules.map((r) => <Card key={r.cite} icon={Landmark} tone="navy" title={r.cite} href={r.href} action={r.href.startsWith("/") ? "Open" : "Read the official text"}>{r.text}</Card>)}</Cards>;
}
export function FinalCta({ title = "Ready to see it in your own home?" }: { title?: string }) {
  return (
    <section className="bg-navy-900 py-20"><div className={`${wrap} text-center`}>
      <Title dark lead="Set up your home, invite your team and try every part with invented residents.">{title}</Title>
      <div className="mb-5 flex flex-wrap justify-center gap-3"><LinkButton href="/start-trial">Start free trial</LinkButton><LinkButton href="/demo" variant="onDark">Request a demo</LinkButton></div>
      <TrialNote dark /><div className="mt-8"><PayMethods compact /></div>
    </div></section>
  );
}
export function PageIntro({ title, children, photo, icon, tone, actions }: { title: string; children?: ReactNode; photo?: PhotoName; icon?: LucideIcon; tone?: IconTone; actions?: boolean }) {
  return (
    <div className="bg-gradient-to-b from-blue-50 to-white"><div className={`${wrap} pb-14 pt-14 text-center lg:pt-20`}>
      {icon && <div data-tilt="" className="mx-auto mb-5 w-fit"><Icon3D icon={icon} tone={tone} size={128} /></div>}
      <h1 className="mx-auto max-w-4xl text-4xl font-extrabold leading-tight sm:text-6xl sm:leading-[1.08]">{title}</h1><SyncRule />
      {children && <div className="mx-auto mt-6 max-w-2xl text-lg leading-8">{children}</div>}
      {actions && <><div className="mb-4 mt-8 flex flex-wrap justify-center gap-3"><LinkButton href="/start-trial">Start free trial</LinkButton><LinkButton href="/demo" variant="secondary">Request a demo</LinkButton></div><TrialNote /></>}
      {photo && <Photo name={photo} eager sizes="(min-width: 1100px) 1000px, 100vw" className="mx-auto mt-12 aspect-[4/3] max-w-5xl rounded-3xl border-4 border-white shadow-2xl shadow-navy-900/25 sm:aspect-[21/9]" />}
    </div></div>
  );
}
export function InDevelopment() {
  return <p className="mx-auto mt-6 max-w-2xl rounded-2xl border border-warning-500/40 bg-warning-50 px-5 py-3.5 text-[0.9375rem] leading-6 text-slate-700"><strong className="font-semibold text-navy-900">For trial use with invented residents.</strong> CareSync isn’t ready for real resident records yet. The examples here show demo data.</p>;
}
