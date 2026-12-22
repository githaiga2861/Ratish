"use client";
import Image from "next/image";
import { useState, useTransition } from "react";
import { Alert, Button, Field } from "@/components/ui";
import { ActionForm } from "@/components/ui/action-form";
import { orgTypes, timezones } from "@/lib/options";
import { confirmLink, createOrganisation, joinOrganisation, registerInvited, requestReset, resendConfirmation, setPassword, signIn, startEnrolment, verifyCode } from "./actions";

export function LoginForm({ next }: { next: string }) {
  return (
    <ActionForm action={signIn} submit="Sign in" pendingLabel="Signing in…" guard={false}>
      {(e) => (<>
        <input type="hidden" name="next" value={next} />
        <Field label="Work email" name="email" type="email" autoComplete="username" required error={e.email} />
        <Field label="Password" name="password" type="password" autoComplete="current-password" required error={e.password} />
      </>)}
    </ActionForm>
  );
}

export function CodeForm({ factorId, next, submit }: { factorId: string; next: string; submit: string }) {
  return (
    <ActionForm action={verifyCode} submit={submit} pendingLabel="Checking…" guard={false}>
      {(e) => (<>
        <input type="hidden" name="factorId" value={factorId} />
        <input type="hidden" name="next" value={next} />
        <Field label="6-digit code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required error={e.code} />
      </>)}
    </ActionForm>
  );
}

export function EnrolForm({ next }: { next: string }) {
  const [setup, setSetup] = useState<{ factorId: string; qr: string; secret: string }>();
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  if (!setup) {
    return (
      <div className="space-y-5">
        {error && <Alert tone="critical">{error}</Alert>}
        <Button disabled={pending} onClick={() => start(async () => {
          try {
            const r = await startEnrolment();
            if ("error" in r) setError(r.error); else setSetup(r);
          } catch { setError("Couldn’t start setup. Check your connection and try again."); }
        })}>{pending ? "Preparing…" : "Set up authenticator"}</Button>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <p>Scan this with your authenticator app, then enter the code it shows.</p>
      <Image src={setup.qr} alt="QR code for your authenticator app" width={176} height={176} unoptimized className="rounded-md border border-slate-200" />
      <p className="text-sm text-slate-600">Can’t scan? Enter this key instead:<br /><code data-testid="totp-secret" className="break-all font-mono text-navy-900">{setup.secret}</code></p>
      <CodeForm factorId={setup.factorId} next={next} submit="Turn on and continue" />
    </div>
  );
}

export function ResetRequestForm() {
  return <ActionForm action={requestReset} submit="Send reset link" pendingLabel="Sending…" guard={false}>{(e) => <Field label="Work email" name="email" type="email" autoComplete="username" required error={e.email} />}</ActionForm>;
}
export function NewPasswordForm() {
  return (
    <ActionForm action={setPassword} submit="Save password" guard={false}>
      {(e) => (<>
        <Field label="New password" name="password" type="password" autoComplete="new-password" required hint="At least 12 characters." error={e.password} />
        <Field label="Repeat new password" name="confirm" type="password" autoComplete="new-password" required error={e.confirm} />
      </>)}
    </ActionForm>
  );
}
export function OrganisationForm({ initial }: { initial: Record<string, string> }) {
  return (
    <ActionForm action={createOrganisation} submit="Create workspace" pendingLabel="Creating…">
      {(e) => (<>
        <Field label="Your name" name="display_name" autoComplete="name" required defaultValue={initial.display_name} error={e.display_name} />
        <Field label="Organization name" name="name" autoComplete="organization" required defaultValue={initial.name} error={e.name} />
        <Field label="Type of organization" name="org_type" options={orgTypes} required defaultValue={initial.org_type} error={e.org_type} />
        <Field label="State" name="state" defaultValue={initial.state ?? "WA"} maxLength={2} required error={e.state} />
        <Field label="Time zone" name="timezone" options={timezones} required defaultValue={initial.timezone} error={e.timezone} />
      </>)}
    </ActionForm>
  );
}
const Hidden = ({ values }: { values: Record<string, string> }) => Object.entries(values).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
export const ConfirmForm = ({ values, submit }: { values: Record<string, string>; submit: string }) => <ActionForm action={confirmLink} submit={submit} pendingLabel="One moment…" guard={false}>{() => <Hidden values={values} />}</ActionForm>;
export const ResendForm = () => <ActionForm action={resendConfirmation} submit="Send it again" variant="secondary" pendingLabel="Sending…" guard={false}>{() => null}</ActionForm>;
export const InvitedAccountForm = ({ token }: { token: string }) => (
  <ActionForm action={registerInvited} submit="Create account" pendingLabel="Creating…" guard={false}>{(e) => <><Hidden values={{ token }} /><Field label="Your name" name="display_name" autoComplete="name" required error={e.display_name} /><Field label="Choose a password" name="password" type="password" autoComplete="new-password" hint="At least 12 characters." required error={e.password} /></>}</ActionForm>
);
export const JoinForm = ({ token, name }: { token: string; name: string }) => (
  <ActionForm action={joinOrganisation} submit="Join" pendingLabel="Joining…" guard={false}>{(e) => <><Hidden values={{ token }} /><Field label="Your name, as your team will see it" name="display_name" autoComplete="name" defaultValue={name} required error={e.display_name} /></>}</ActionForm>
);
