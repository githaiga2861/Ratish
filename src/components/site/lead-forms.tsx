"use client";
import { signUp } from "@/app/(auth)/actions";
import { sendLead } from "@/app/(site)/lead-actions";
import { Field } from "@/components/ui";
import { ActionForm } from "@/components/ui/action-form";
import { orgTypes, timezones, topics } from "@/lib/options";

function Trap({ kind }: { kind: string }) {
  return <><input type="hidden" name="kind" value={kind} /><div aria-hidden="true" className="absolute -left-[9999px]"><label>Leave this empty<input name="website" tabIndex={-1} autoComplete="off" /></label></div></>;
}
const Person = ({ e }: { e: Record<string, string> }) => <><Field label="Your name" name="name" autoComplete="name" required error={e.name} /><Field label="Work email" name="email" type="email" autoComplete="email" required error={e.email} /></>;
const Org = ({ e }: { e: Record<string, string> }) => <><Field label="Organization name" name="organisation" autoComplete="organization" required error={e.organisation} /><Field label="Type of organization" name="org_type" options={orgTypes} required error={e.org_type} /></>;
const shared = { action: sendLead, pendingLabel: "Sending…", resetOnSuccess: true, guard: false };

export const SignUpForm = () => (
  <ActionForm action={signUp} submit="Start free trial" pendingLabel="Creating your account…" guard={false}>{(e) => <><Trap kind="trial" />
    <Field label="Your name" name="display_name" autoComplete="name" required error={e.display_name} /><Field label="Work email" name="email" type="email" autoComplete="email" required error={e.email} />
    <Field label="Password" name="password" type="password" autoComplete="new-password" hint="At least 12 characters." required error={e.password} />
    <Field label="Organization name" name="name" autoComplete="organization" required error={e.name} /><Field label="Type of organization" name="org_type" options={orgTypes} required error={e.org_type} />
    <div className="grid grid-cols-3 gap-4"><Field label="State" name="state" defaultValue="WA" maxLength={2} required error={e.state} /><Field label="Facilities" name="facilities" inputMode="numeric" defaultValue="1" required error={e.facilities} /><Field label="Residents" name="beds" inputMode="numeric" required error={e.beds} /></div>
    <Field label="Time zone" name="timezone" options={timezones} required error={e.timezone} /></>}</ActionForm>
);
export const DemoForm = () => (
  <ActionForm {...shared} submit="Request a demo">{(e) => <><Trap kind="demo" /><Person e={e} /><Org e={e} />
    <div className="grid grid-cols-2 gap-4"><Field label="State" name="state" defaultValue="WA" maxLength={2} required error={e.state} /><Field label="Facilities" name="facilities" inputMode="numeric" defaultValue="1" required error={e.facilities} /></div>
    <Field label="Good days and times" name="preferred" hint="Include your time zone, for example Tuesday mornings, Pacific." maxLength={200} error={e.preferred} />
    <Field label="What would you like to see?" name="message" rows={4} maxLength={2000} error={e.message} hint="Please leave out resident information." /></>}</ActionForm>
);
export const ContactForm = ({ topic }: { topic: string }) => (
  <ActionForm {...shared} submit="Send message">{(e) => <><Trap kind="contact" /><Person e={e} /><Field label="Topic" name="topic" options={topics} defaultValue={topic} required error={e.topic} /><Field label="Message" name="message" rows={6} maxLength={2000} required hint="Please leave out resident information." error={e.message} /></>}</ActionForm>
);
export const NewsletterForm = () => <ActionForm {...shared} submit="Sign up">{(e) => <><Trap kind="newsletter" /><Field label="Email" name="email" type="email" autoComplete="email" required error={e.email} /></>}</ActionForm>;
