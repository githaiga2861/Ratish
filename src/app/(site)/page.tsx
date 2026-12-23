import { Banknote, BedDouble, ClipboardCheck, ClipboardList, DatabaseZap, FileSignature, HeartHandshake, HeartPulse, History, HousePlus, KeyRound, PhoneCall, ShieldCheck, Smartphone, Stethoscope, UserCog, UserPlus } from "lucide-react";
import Link from "next/link";
import { AppShot, type Shot } from "@/components/site/app-shot";
import { Calculator } from "@/components/site/calculator";
import { Card, Cards, Faq, FinalCta, JsonLd, PaymentSection, Photo, Section, SyncRule, textLink, TrialNote, wrap } from "@/components/site/parts";
import { ShiftDemo } from "@/components/site/shift-demo";
import { TabDemos } from "@/components/site/tab-demos";
import { LinkButton } from "@/components/ui/link-button";
import { industries } from "@/content/industries";
import { groups, modules } from "@/content/modules";
import type { PhotoName } from "@/content/photos";
import { homeFaq } from "@/content/site";
import { industryLook, moduleLook } from "@/content/visuals";

const screens: [Shot, string, string][] = [["dashboard", "Start with what matters", "Doses due, tasks left and anything overdue, on one screen."], ["schedule", "Plan the week", "See who is working, fill open shifts and catch double bookings."], ["medications", "Give medication with care", "A second person checks each order before anyone can give it."], ["compliance", "Stay ready for inspection", "Missing papers, late reviews and drills, listed before they become a problem."]];
const roles = [
  [UserCog, "blue", "team", "Owners and administrators", "See open beds, who is on shift and what an inspector would ask for. No phone calls needed."],
  [Stethoscope, "teal", "checkup", "Nurses", "See abnormal vitals, refused doses and visit dates for every home you serve, most urgent first."],
  [HeartHandshake, "gold", "bedside", "Caregivers", "Open your phone, see your residents and finish charting before your shift ends."],
  [Banknote, "navy", "notes", "Billing staff", "Send invoices that already count hospital days and mid-month move-ins."],
] as const satisfies readonly (readonly [unknown, string, PhotoName, string, string])[];
const journey = [
  [PhoneCall, "blue", "First call", "A family asks about a room."], [HousePlus, "teal", "Tour", "You book the visit and follow up."], [HeartPulse, "blue", "Assessment", "A nurse records needs and risks."], [UserPlus, "gold", "Admission", "The inquiry becomes a resident record."],
  [ClipboardList, "blue", "Care plan", "Needs turn into tasks for each shift."], [BedDouble, "teal", "Daily care", "Doses, notes and vitals, as they happen."], [Banknote, "gold", "Billing", "Stay dates and rates make the invoice."], [ClipboardCheck, "navy", "Inspection", "Your records are already in order."],
] as const;
const safety = [
  [DatabaseZap, "blue", "Kept separate", "One organization can never open another organization’s records."], [History, "navy", "Always logged", "The history of who changed what can’t be edited or erased."],
  [KeyRound, "teal", "Two-step sign-in", "Required for administrators, managers, nurses and billing staff."], [FileSignature, "gold", "Agreements first", "No real resident information until privacy agreements are signed."],
] as const;

export default function Home() {
  return (
    <>
      <JsonLd data={{ "@context": "https://schema.org", "@graph": [{ "@type": "Organization", name: "CareSync", slogan: "Every Team. Every Task. In Sync." }, { "@type": "SoftwareApplication", name: "CareSync", applicationCategory: "BusinessApplication", operatingSystem: "Web" }] }} />
      <section className="overflow-hidden bg-gradient-to-b from-blue-50 via-blue-50 to-white"><div className={`${wrap} pb-16 pt-14 text-center lg:pt-20`}>
        <h1 className="mx-auto max-w-4xl text-[2.75rem] font-extrabold leading-[1.06] sm:text-7xl">One place to run your whole care home</h1><SyncRule />
        <p className="mx-auto mt-6 max-w-2xl text-xl leading-8">Resident records, medication, care plans, staffing, billing and compliance. What one person records, the whole team can see.</p>
        <div className="mb-4 mt-8 flex flex-wrap justify-center gap-3"><LinkButton href="/start-trial" className="!min-h-13 !px-7 !text-lg">Start free trial</LinkButton><LinkButton href="/product" variant="secondary" className="!min-h-13 !px-7 !text-lg">See how it works</LinkButton></div>
        <TrialNote />
        <div className="mt-12 grid gap-4 sm:grid-cols-12"><Photo name="meds" eager sizes="(min-width: 640px) 60vw, 100vw" className="aspect-[4/3] rounded-3xl border-4 border-white shadow-2xl shadow-navy-900/20 sm:col-span-7 sm:aspect-auto sm:min-h-96" /><div className="grid grid-cols-2 gap-4 sm:col-span-5 sm:grid-cols-1"><Photo name="pressure" eager className="aspect-[4/3] rounded-3xl border-4 border-white shadow-xl shadow-navy-900/20 sm:aspect-auto sm:min-h-44" /><Photo name="house" eager className="aspect-[4/3] rounded-3xl border-4 border-white shadow-xl shadow-navy-900/20 sm:aspect-auto sm:min-h-44" /></div></div>
        <p className="mt-8 font-display text-lg font-bold text-navy-900">Built inside a working Washington Adult Family Home. <Link className={textLink} href="/about">Read our story</Link></p>
      </div></section>

      <Section title="See it work in ten seconds" lead="Tap “Given” or “Refused” on the caregiver’s phone. Watch it reach the office."><ShiftDemo /></Section>

      <Section look="mist" title="Everything your home needs" lead="Sixteen parts that share the same residents, staff and dates, so nothing is typed twice.">
        <div className="space-y-14">{groups.map((g) => <div key={g}><h3 className="mb-6 text-center text-2xl font-bold">{g}</h3><Cards wide={modules.filter((m) => m.group === g).length % 3 !== 0}>{modules.filter((m) => m.group === g).map((m) => { const [icon, tone] = moduleLook[m.slug]!; return <Card key={m.slug} icon={icon} tone={tone} title={m.name} href={`/product/${m.slug}`} action="Learn more">{m.summary}</Card>; })}</Cards></div>)}</div>
      </Section>

      <Section title="A look at the real product" lead="These are real CareSync screens, filled with invented people."><Cards wide>{screens.map(([shot, t, d]) => <li key={shot} className="flex"><div data-tilt="" className="card3d w-full rounded-2xl border border-slate-200 bg-white p-5 text-center"><AppShot name={shot} /><h3 className="mt-5 text-xl font-bold">{t}</h3><p className="mt-1">{d}</p></div></li>)}</Cards></Section>

      <Section look="mist" title="Made for every person on your team"><Cards wide>{roles.map(([icon, tone, photo, t, d]) => <Card key={t} icon={icon} tone={tone} photo={photo} title={t}>{d}</Card>)}</Cards></Section>

      <Section title="Try it yourself" lead="Write a note, close a gap or finish a checklist. Nothing you type is sent anywhere."><TabDemos /></Section>

      <Section look="navy" title="From first call to inspection day" lead="One record follows each resident the whole way."><ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{journey.map(([icon, tone, t, d], i) => <Card key={t} icon={icon} tone={tone} title={`${i + 1}. ${t}`}>{d}</Card>)}</ol></Section>

      <Section title="Made for your kind of care"><Cards>{industries.map((i) => { const [icon, tone, photo] = industryLook[i.slug]!; return <Card key={i.slug} icon={icon} tone={tone} photo={photo} title={i.name} href={`/industries/${i.slug}`} action="Learn more">{i.headline}.</Card>; })}</Cards></Section>

      <Section look="mist" title="Private by design" lead={<Link className={textLink} href="/security">See how we protect records</Link>}><Cards wide>{safety.map(([icon, tone, t, d]) => <Card key={t} icon={icon} tone={tone} title={t}>{d}</Card>)}</Cards></Section>

      <Section title="Caregivers do it all from a phone" lead="Large buttons, one resident at a time, and a clear next step."><div className="grid items-center gap-10 md:grid-cols-2"><AppShot name="phone" /><ul className="grid gap-5"><Card icon={Smartphone} title="No app store needed">Open CareSync in the phone’s browser and add it to the home screen.</Card><Card icon={ShieldCheck} tone="teal" title="Five checks, every dose">Right resident, drug, dose, route and time, before a dose is charted.</Card></ul></div></Section>

      <Section look="mist" title="What will it cost?" lead={<>One price per facility. Invite your whole team. <Link className={textLink} href="/pricing">Compare the plans</Link></>}><Calculator /></Section>
      <PaymentSection />
      <Faq items={homeFaq} />
      <FinalCta />
    </>
  );
}
