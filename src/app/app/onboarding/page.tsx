import clsx from "clsx";
import { Check } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Button, PageHeader } from "@/components/ui";
import { LinkButton } from "@/components/ui/link-button";
import { requirePaymentMethod, requireWorkspace } from "@/lib/session";
import { skipStep } from "../actions";
import { FacilityForm } from "../facilities/form";
import { MigrationForm, ResidentForm, ResidentImportForm } from "../residents/form";
import { ProfileForm, SetupForm } from "../settings/form";
import { BulkInviteForm, InviteForm } from "../staff/form";
import { finished, nextStep, steps, type OnboardingState } from "./steps";
export const metadata: Metadata = { title: "Set up your workspace" };

export default async function Onboarding({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const { step } = await searchParams;
  const { db, workspace } = await requireWorkspace();
  if (workspace.role_key !== "org_admin") notFound();
  await requirePaymentMethod();
  const org = workspace.organisation_id;
  const [state, details, places, hours] = await Promise.all([
    db.rpc("onboarding_state", { p_org: org }).single<OnboardingState>(),
    db.from("organisations").select("legal_name, npi, address_line1, city, postal_code, note_expectation, idle_timeout_minutes, required_documents").eq("id", org).single(),
    db.from("facilities").select("id, name").eq("organisation_id", org).is("archived_at", null).order("name"),
    db.from("facility_settings").select("day_start, evening_start, night_start, med_pass_times").eq("organisation_id", org).limit(1),
  ]);
  if (state.error || details.error || places.error || hours.error) throw new Error("Onboarding query failed");
  const s = state.data;
  const current = steps.find((x) => x.key === step)?.key;
  // Pin the step in the address, so finishing one doesn't pull the page away before its result is read.
  if (!current) { const next = nextStep(s); redirect(next ? `/app/onboarding?step=${next}` : "/app"); }
  if (current !== "organisation" && current !== "facility" && places.data.length === 0) redirect("/app/onboarding?step=facility");
  const more = (key: "staff" | "residents", next: string, added: boolean) => added
    ? <LinkButton className="mt-8" variant="secondary" href={`/app/onboarding?step=${next}`}>Continue</LinkButton>
    : <form action={skipStep.bind(null, key)} className="mt-8"><Button type="submit" variant="secondary">Skip for now</Button></form>;
  return (
    <>
      <PageHeader title="Set up your workspace" description="Your progress is saved after each step, so you can stop and come back."><Link className="font-medium text-blue-600 underline underline-offset-4" href="/app">Finish later</Link></PageHeader>
      <div className="grid gap-10 lg:grid-cols-[15rem_minmax(0,32rem)]">
        <ol className="flex flex-col gap-1">
          {steps.map((x, i) => {
            const done = finished(s, x.key), here = x.key === current;
            return <li key={x.key}><Link href={`/app/onboarding?step=${x.key}`} aria-current={here ? "step" : undefined} className={clsx("flex min-h-11 items-center gap-3 rounded-md px-3", here ? "bg-blue-50 font-semibold text-navy-900" : "hover:bg-slate-50")}><span className={clsx("grid size-6 shrink-0 place-items-center rounded-full text-sm", done ? "bg-success text-white" : "border border-slate-400")}>{done ? <Check size={14} aria-label="Done" /> : i + 1}</span>{x.label}</Link></li>;
          })}
        </ol>
        <div>
          <h2 className="mb-5 text-xl">{steps.find((x) => x.key === current)!.label}</h2>
          {current === "organisation" && <ProfileForm initial={details.data} next="/app/onboarding?step=facility" />}
          {current === "facility" && (places.data.length > 0
            ? <><p className="mb-5">You’ve added {places.data.map((p) => p.name).join(", ")}. You can add more from Facilities.</p><LinkButton href="/app/onboarding?step=staff">Continue</LinkButton></>
            : <FacilityForm next="/app/onboarding?step=staff" />)}
          {current === "staff" && <><InviteForm facilities={places.data} /><details className="mt-8"><summary className="cursor-pointer font-medium text-navy-900">Invite several people from a spreadsheet</summary><div className="mt-4"><BulkInviteForm /></div></details>{more("staff", "residents", s.staff)}</>}
          {current === "residents" && <><ResidentForm facilities={places.data} /><details className="mt-8"><summary className="cursor-pointer font-medium text-navy-900">Import a spreadsheet</summary><div className="mt-4"><ResidentImportForm /></div></details><details className="mt-4"><summary className="cursor-pointer font-medium text-navy-900">Move from another system</summary><div className="mt-4"><p className="mb-4">Tell us what you use, and we’ll email you about moving your records.</p><MigrationForm /></div></details>{more("residents", "settings", s.residents)}</>}
          {current === "settings" && <SetupForm hours={hours.data[0]!} rules={details.data} />}
        </div>
      </div>
    </>
  );
}
